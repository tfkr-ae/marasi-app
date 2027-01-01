// Bundles what goes into an extension interface's two frames as text:
// `import { css, sdk, relay } from "virtual:interface-scripts"` and the opt-in
// CodeMirror bundle `import { editor } from "virtual:interface-editor"` (lazy-
// loaded only when a rig declares `clients["marasi-app"].editor: true`). The
// scripts run apart from the app, so each is one classic script with nothing
// to load. The CSS is the SDK's styles over the app's theme (interfaceTheme.js).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, transformWithEsbuild } from "vite";
import { THEME_FILES, themeCss } from "./interfaceTheme.js";

const ID = "virtual:interface-scripts";
const EDITOR_ID = "virtual:interface-editor";
const SOURCE = fileURLToPath(new URL("./src/lib/extensions/interface", import.meta.url));
const ENTRIES = { sdk: path.join(SOURCE, "sdk", "main.js"), relay: path.join(SOURCE, "relay.js") };
const EDITOR_ENTRY = path.join(SOURCE, "sdk", "editorBundle.js");
const STYLES = path.join(SOURCE, "sdk", "styles.css");
const THEME = THEME_FILES[0];

/** The styles, over the theme as its file has it now. */
async function styles() {
	const { tfkrTheme } = await import(`${pathToFileURL(THEME)}?${Date.now()}`);
	const { code } = await transformWithEsbuild(themeCss(tfkrTheme.properties) + (await readFile(STYLES, "utf8")), STYLES, { loader: "css", minify: true, sourcemap: false });
	return code;
}

/** One entry's bundle: `{code, files}`, the files it is made of. */
async function bundle(input) {
	const { output } = await build({
		configFile: false,
		logLevel: "error",
		build: { write: false, target: "es2020", rollupOptions: { input, output: { format: "iife" } } },
	});
	return { code: output[0].code, files: output[0].moduleIds };
}

/** The Vite plugin. */
export function interfaceScripts() {
	return {
		name: "marasi-interface-scripts",
		resolveId: (id) => (id === ID || id === EDITOR_ID ? `\0${id}` : null),
		async load(id) {
			if (id === `\0${EDITOR_ID}`) {
				const { code, files } = await bundle(EDITOR_ENTRY);
				for (const file of files) if (path.isAbsolute(file)) this.addWatchFile(file);
				return `export const editor = ${JSON.stringify(code)};`;
			}
			if (id !== `\0${ID}`) return null;
			const lines = [];
			for (const [name, input] of Object.entries(ENTRIES)) {
				const { code, files } = await bundle(input);
				for (const file of files) if (path.isAbsolute(file)) this.addWatchFile(file);
				lines.push(`export const ${name} = ${JSON.stringify(code)};`);
			}
			for (const file of [...THEME_FILES, STYLES]) this.addWatchFile(file);
			lines.push(`export const css = ${JSON.stringify(await styles())};`);
			return lines.join("\n");
		},
	};
}
