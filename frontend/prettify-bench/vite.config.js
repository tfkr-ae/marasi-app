// Builds the Prettify benchmark's page into .prettify-bench/, as production
// code. It is separate from the app's vite.config.js and never part of the
// app's build.
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
	root: fileURLToPath(new URL(".", import.meta.url)),
	publicDir: false,
	plugins: [svelte({ configFile: false })],
	build: {
		outDir: fileURLToPath(new URL("../.prettify-bench/page", import.meta.url)),
		emptyOutDir: true,
		chunkSizeWarningLimit: 8000,
	},
	logLevel: "warn",
});
