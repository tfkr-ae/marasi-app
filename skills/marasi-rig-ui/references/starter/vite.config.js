import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// An interface is one HTML file with everything in it: it can load nothing.
export default defineConfig({
  plugins: [svelte(), viteSingleFile()],
  build: {
    outDir: "assets/web",
    // So the file is replaced, and never missing while `push --watch` looks.
    emptyOutDir: false,
    modulePreload: false,
  },
});
