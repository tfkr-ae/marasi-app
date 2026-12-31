import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	PINNED_EXCALIDRAW_VERSION,
	patchExcalidrawLaserTrails,
	verifyExcalidrawPatch,
} from "./excalidrawPatch.js";

const FRONTEND_DIR = fileURLToPath(new URL(".", import.meta.url));
const INSTALLED_PKG = path.join(FRONTEND_DIR, "node_modules", "@excalidraw", "excalidraw");

function tempDir() {
	return fs.mkdtempSync(path.join(os.tmpdir(), "excalidraw-patch-"));
}

test("installed @excalidraw/excalidraw matches the pinned version and both dev/prod bundles patch cleanly", () => {
	assert.doesNotThrow(() => verifyExcalidrawPatch({ packageDir: INSTALLED_PKG }));
	for (const kind of ["prod", "dev"]) {
		const raw = fs.readFileSync(path.join(INSTALLED_PKG, "dist", kind, "index.js"), "utf8");
		const patched = patchExcalidrawLaserTrails(raw, kind);
		assert.notEqual(patched, raw);
		// Re-applying to already-patched output must fail loudly (no silent no-op).
		assert.throws(() => patchExcalidrawLaserTrails(patched, kind), /did not match/);
	}
});

test("fails loudly when the installed version does not match the pin", () => {
	const dir = tempDir();
	fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: "0.19.0" }));
	assert.throws(
		() => verifyExcalidrawPatch({ packageDir: dir }),
		new RegExp(`pinned to @excalidraw/excalidraw@${PINNED_EXCALIDRAW_VERSION}, found 0\\.19\\.0`),
	);
});

test("fails loudly when the expected LaserTrails snippet is missing or duplicated", () => {
	assert.throws(() => patchExcalidrawLaserTrails("class LaserTrails {}", "dev"), /did not match/);
	assert.throws(() => patchExcalidrawLaserTrails("class LaserTrails {}", "prod"), /did not match/);
	const prodRaw = fs.readFileSync(path.join(INSTALLED_PKG, "dist", "prod", "index.js"), "utf8");
	assert.throws(() => patchExcalidrawLaserTrails(prodRaw + prodRaw, "prod"), /matched more than once/);
});

test("patched LaserTrails skips collab rAF when idle, starts localTrail, and aborts onFrame when collaborators empty", () => {
	for (const kind of ["dev", "prod"]) {
		const raw = fs.readFileSync(path.join(INSTALLED_PKG, "dist", kind, "index.js"), "utf8");
		const patched = patchExcalidrawLaserTrails(raw, kind);
		const anchor = kind === "dev" ? "this.localTrail.endPath();\n  }" : "this.localTrail.endPath()}";
		const anchorIdx = patched.indexOf(anchor);
		assert.notEqual(anchorIdx, -1, `${kind}: missing anchor`);
		const startIdx = patched.indexOf("start(", anchorIdx + anchor.length);
		const endIdx = patched.indexOf("updateCollabTrails() {", startIdx) !== -1
			? patched.indexOf("updateCollabTrails() {", startIdx)
			: patched.indexOf("updateCollabTrails(){", startIdx);
		assert.ok(startIdx !== -1 && endIdx !== -1, `${kind}: missing method bounds`);
		const methods = patched.slice(startIdx, endIdx);
		const Cls = new Function(`return class { ${methods} updateCollabTrails() { this.updated++; } };`)();

		const started = [];
		const stopped = [];
		const localStarted = [];
		const trail = new Cls();
		trail.animationFrameHandler = { start: (k) => started.push(k), stop: (k) => stopped.push(k) };
		trail.localTrail = { start: (c) => localStarted.push(c), stop: () => {} };
		trail.collabTrails = new Map();
		trail.updated = 0;
		trail.app = { state: { collaborators: new Map() } };

		const svg = {};
		trail.start(svg);
		assert.equal(trail.container, svg, kind);
		assert.deepEqual(localStarted, [svg], kind);
		assert.equal(started.length, 0, `${kind}: idle LaserTrails.start must not schedule collab rAF`);
		assert.equal(trail.onFrame(), true, `${kind}: idle LaserTrails.onFrame must abort rAF loop`);
		assert.deepEqual(stopped, [trail], kind);
		assert.equal(trail.updated, 0, kind);

		// When a collaborator is present, both start() and onFrame() still run collab updates.
		trail.app.state.collaborators.set("peer-1", {});
		trail.start(svg);
		assert.deepEqual(started, [trail], kind);
		assert.equal(trail.onFrame(), undefined, kind);
		assert.equal(trail.updated, 1, kind);
	}
});
