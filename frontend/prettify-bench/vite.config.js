// Builds the Prettify benchmark's page into .prettify-bench/, as production
// code. It is separate from the app's vite.config.js and never part of the
// app's build.
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// The page never calls Go, so it does without the Wails bindings, which only a
// Go build makes: a call never answers.
const BINDINGS = /\/bindings\/github\.com\//;
const noBindings = {
	name: "no-bindings",
	enforce: "pre",
	resolveId: (source) => (BINDINGS.test(source) ? { id: "\0bindings", syntheticNamedExports: true } : null),
	load: (id) => (id === "\0bindings" ? "export default new Proxy({}, { get: () => () => new Promise(() => {}) });" : null),
};

export default defineConfig({
	root: fileURLToPath(new URL(".", import.meta.url)),
	publicDir: false,
	plugins: [noBindings, svelte({ configFile: false })],
	build: {
		outDir: fileURLToPath(new URL("../.prettify-bench/page", import.meta.url)),
		emptyOutDir: true,
		chunkSizeWarningLimit: 8000,
	},
	logLevel: "warn",
});
