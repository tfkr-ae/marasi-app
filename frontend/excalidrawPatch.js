// Build-time patch for @excalidraw/excalidraw@0.18.1: stops LaserTrails from
// spinning a 60 fps requestAnimationFrame loop when collaborators.size === 0
// (Marasi disables collaboration and keeps Excalidraw mounted across route
// switches so Undo history and viewport survive). Local laser pointer and
// eraser trails use their own AnimatedTrail instances, which already stop
// themselves when idle.
//
// Pinned to 0.18.1 and intentionally fail-loud: upgrading @excalidraw/excalidraw
// fails at build start and transform time so the patch is either removed (if
// fixed upstream) or updated deliberately.
import fs from "node:fs";
import path from "node:path";

export const PINNED_EXCALIDRAW_VERSION = "0.18.1";

const TARGET_BUNDLE_RE = /node_modules\/@excalidraw\/excalidraw\/dist\/(dev|prod)\/index\.js$/;

const PATCHES = {
	prod: {
		target:
			"start(o){this.container=o,this.animationFrameHandler.start(this),this.localTrail.start(o)}stop(){this.animationFrameHandler.stop(this),this.localTrail.stop()}onFrame(){this.updateCollabTrails()}",
		replacement:
			"start(o){this.container=o,this.app.state.collaborators?.size>0&&this.animationFrameHandler.start(this),this.localTrail.start(o)}stop(){this.animationFrameHandler.stop(this),this.localTrail.stop()}onFrame(){if(!this.app.state.collaborators?.size&&this.collabTrails.size===0)return this.animationFrameHandler.stop(this),!0;this.updateCollabTrails()}",
	},
	dev: {
		target: [
			"  start(container) {",
			"    this.container = container;",
			"    this.animationFrameHandler.start(this);",
			"    this.localTrail.start(container);",
			"  }",
			"  stop() {",
			"    this.animationFrameHandler.stop(this);",
			"    this.localTrail.stop();",
			"  }",
			"  onFrame() {",
			"    this.updateCollabTrails();",
			"  }",
		].join("\n"),
		replacement: [
			"  start(container) {",
			"    this.container = container;",
			"    if (this.app.state.collaborators?.size > 0) {",
			"      this.animationFrameHandler.start(this);",
			"    }",
			"    this.localTrail.start(container);",
			"  }",
			"  stop() {",
			"    this.animationFrameHandler.stop(this);",
			"    this.localTrail.stop();",
			"  }",
			"  onFrame() {",
			"    if (!this.app.state.collaborators?.size && this.collabTrails.size === 0) {",
			"      this.animationFrameHandler.stop(this);",
			"      return true;",
			"    }",
			"    this.updateCollabTrails();",
			"  }",
		].join("\n"),
	},
};

function bundleKind(id) {
	const normalized = id.split("?")[0].replaceAll("\\", "/");
	const match = TARGET_BUNDLE_RE.exec(normalized);
	return match ? match[1] : null;
}

/**
 * Patches LaserTrails in an @excalidraw/excalidraw dist/(dev|prod)/index.js
 * bundle. Throws if the expected snippet is missing or appears more than once.
 */
export function patchExcalidrawLaserTrails(code, kind) {
	const spec = PATCHES[kind];
	if (!spec) throw new Error(`Unknown Excalidraw bundle kind: ${kind}`);
	const first = code.indexOf(spec.target);
	if (first === -1) {
		throw new Error(
			`Excalidraw LaserTrails patch (${PINNED_EXCALIDRAW_VERSION}, ${kind}) did not match; ` +
				"update or remove frontend/excalidrawPatch.js after checking whether upstream fixed the idle collaborator rAF loop.",
		);
	}
	const second = code.indexOf(spec.target, first + spec.target.length);
	if (second !== -1) {
		throw new Error(
			`Excalidraw LaserTrails patch (${PINNED_EXCALIDRAW_VERSION}, ${kind}) matched more than once; refusing ambiguous transform.`,
		);
	}
	return code.slice(0, first) + spec.replacement + code.slice(first + spec.target.length);
}

/**
 * Verifies the installed @excalidraw/excalidraw package matches the pinned
 * version and that both dist/dev/index.js and dist/prod/index.js match the
 * expected LaserTrails snippet.
 */
export function verifyExcalidrawPatch({ packageDir }) {
	const pkgPath = path.join(packageDir, "package.json");
	if (!fs.existsSync(pkgPath)) {
		throw new Error(`@excalidraw/excalidraw package.json not found at ${pkgPath}; run npm install`);
	}
	const { version } = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
	if (version !== PINNED_EXCALIDRAW_VERSION) {
		throw new Error(
			`Excalidraw LaserTrails patch is pinned to @excalidraw/excalidraw@${PINNED_EXCALIDRAW_VERSION}, ` +
				`found ${version}; update or remove frontend/excalidrawPatch.js after checking upstream LaserTrails.`,
		);
	}
	for (const kind of ["prod", "dev"]) {
		const bundlePath = path.join(packageDir, "dist", kind, "index.js");
		if (!fs.existsSync(bundlePath)) {
			throw new Error(`Excalidraw ${kind} bundle not found at ${bundlePath}; run npm install`);
		}
		patchExcalidrawLaserTrails(fs.readFileSync(bundlePath, "utf8"), kind);
	}
}

function esbuildExcalidrawPatchPlugin() {
	return {
		name: "marasi-excalidraw-laser-patch",
		setup(build) {
			build.onLoad(
				{ filter: /@excalidraw[\\/]excalidraw[\\/]dist[\\/](dev|prod)[\\/]index\.js$/ },
				async (args) => {
					const kind = bundleKind(args.path);
					if (!kind) return null;
					const code = await fs.promises.readFile(args.path, "utf8");
					return {
						contents: patchExcalidrawLaserTrails(code, kind),
						loader: "js",
					};
				},
			);
		},
	};
}

/**
 * Vite plugin that patches Excalidraw's idle collaborator LaserTrails loop in
 * both Vite builds (Rollup transform) and Vite dev pre-bundling (esbuild).
 */
export function excalidrawPatch({ root }) {
	let verified = false;
	return {
		name: "marasi-excalidraw-laser-patch",
		enforce: "pre",
		config() {
			return {
				optimizeDeps: {
					esbuildOptions: {
						plugins: [esbuildExcalidrawPatchPlugin()],
					},
				},
			};
		},
		buildStart() {
			if (verified) return;
			verified = true;
			verifyExcalidrawPatch({
				packageDir: path.join(root, "node_modules", "@excalidraw", "excalidraw"),
			});
		},
		transform(code, id) {
			const kind = bundleKind(id);
			if (!kind) return null;
			return {
				code: patchExcalidrawLaserTrails(code, kind),
				map: null,
			};
		},
	};
}
