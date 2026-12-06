// @ts-check
import { join } from 'path';

// 1. Import the Skeleton plugin
import { skeleton } from '@skeletonlabs/tw-plugin';
import { tfkrTheme } from './tfkr-theme'
import forms from '@tailwindcss/forms';
import plugin from 'tailwindcss/plugin';

// text-dim-60 and the like: the inherited text colour at that alpha, for
// quiet labels and icons. Use it instead of opacity-* on text: an opacity
// makes a layer, and the Android emulator's web view (SwiftShader) leaves
// such layers unpainted or cut short after a layout change, which can blank
// unrelated text beside them too (docs/agents/maps/ui.md, Mobile).
const textDim = plugin(({ matchUtilities, theme }) => {
	matchUtilities(
		{
			'text-dim': (value) => ({
				color: `color-mix(in srgb, currentColor ${Math.round(parseFloat(value) * 100)}%, transparent)`,
			}),
		},
		{ values: theme('opacity') },
	);
});
/** @type {import('tailwindcss').Config} */
export default {
	// 2. Opt for dark mode to be handled via the class method
	darkMode: 'selector',
	// hover: variants apply only where a pointer can hover: a mouse is
	// unchanged, and a touch screen (the iOS app) keeps no tint where a
	// finger last was.
	future: { hoverOnlyWhenSupported: true },
	content: [
		'./src/**/*.{html,js,svelte,ts}',
		// 3. Append the path to the Skeleton package
		join(require.resolve(
			'@skeletonlabs/skeleton'),
			'../**/*.{html,js,svelte,ts}'
		)
	],
	theme: {
		extend: {
			// The dense end of the type scale, below text-xs. Sizes are in rem so
			// Text size scales them (docs/adr/2026-10-29-text-size-scales-the-root-font-size.md).
			// Font size only, with no line height, like the text-[11px] and
			// text-[10px] classes they replace.
			fontSize: {
				'2xs': '0.6875rem',
				'3xs': '0.625rem',
			},
		},
	},
	plugins: [
		forms,
		textDim,
		// 4. Append the Skeleton plugin (after other plugins)
		skeleton({
			themes: {custom: [tfkrTheme], preset: ["skeleton"]}
		})
	]
}
