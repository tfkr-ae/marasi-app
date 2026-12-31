import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { openSourceNotices } from './notices.js';
import { excalidrawAssets } from './excalidrawAssets.js';
import { excalidrawPatch } from './excalidrawPatch.js';
import { interfaceScripts } from './interfaceScripts.js';

const frontendRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
	plugins: [
		excalidrawAssets({ root: frontendRoot }),
		excalidrawPatch({ root: frontendRoot }),
		interfaceScripts(),
		sveltekit(),
		openSourceNotices({ repoRoot: fileURLToPath(new URL('..', import.meta.url)) })
	],
	resolve: {
		preserveSymlinks: true,
	},
	server: {
		host: 'localhost',
		port: 5173,
		strictPort: true,
		hmr: {
			protocol: 'ws',
			host: 'localhost',
			port: 5173,
			clientPort: 5173,
		},
	},
	build: {
		rollupOptions: {
			output: {
				experimentalMinChunkSize: 8000,
				manualChunks: (id) => {
					if (id.includes('node_modules')) {
						if (
							id.includes('/node_modules/svelte/') ||
							id.includes('@skeletonlabs/skeleton') ||
							id.includes('svelte-feather-icons')
						) {
							return 'vendor';
						}
						if (
							id.includes('@codemirror') ||
							id.includes('@lezer') ||
							id.includes('svelte-codemirror-editor') ||
							id.includes('/node_modules/codemirror/')
						) {
							return 'codemirror';
						}
					}
				}
			}
		},
		chunkSizeWarningLimit: 1600,
	}
});
