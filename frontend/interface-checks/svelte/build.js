// Prints the interface in this folder as one script, for cases/stores.js. It
// has a process of its own: Vite sets NODE_ENV to production in the one it
// builds in, and an `npm ci` started from there leaves out the dev dependencies.
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";

const { output } = await build({
  configFile: false,
  root: fileURLToPath(new URL("../..", import.meta.url)),
  logLevel: "error",
  plugins: [svelte({ configFile: false, compilerOptions: { css: "injected" } })],
  build: { write: false, rollupOptions: { input: fileURLToPath(new URL("./main.js", import.meta.url)), output: { format: "iife" } } },
});
process.stdout.write(output[0].code);
