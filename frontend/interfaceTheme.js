// The CSS variables every interface starts from, made from what the app itself
// is styled with: the colour ramps of tfkr-theme.js, Tailwind's text sizes with
// tailwind.config.js's own, and the Logbook's severity colours.
import path from "node:path";
import { fileURLToPath } from "node:url";
import loadConfig from "tailwindcss/loadConfig.js";
import resolveConfig from "tailwindcss/resolveConfig.js";
import { SEVERITY_BADGE } from "./src/lib/logbook/severityColors.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

/** The files the variables come from, to build again when one changes. */
export const THEME_FILES = ["tfkr-theme.js", "tailwind.config.js", "src/lib/logbook/severityColors.js"].map((file) => path.join(ROOT, file));

/** The sizes the app's pages use (DESIGN.md, "Typography"). */
const TEXT_SIZES = ["3xs", "2xs", "xs", "sm", "base"];

/** `:root{…}` in the layer of sdk/styles.css, from a Skeleton theme's `properties`. */
export function themeCss(properties) {
	const { colors, fontSize } = resolveConfig(loadConfig(path.join(ROOT, "tailwind.config.js"))).theme;
	const variables = {};
	for (const [name, value] of Object.entries(properties)) {
		const [, step] = /^--color-(\w+-\d+)$/.exec(name) ?? [];
		if (step) variables[step] = `rgb(${value})`;
	}
	for (const size of TEXT_SIZES) variables[`text-${size}`] = [fontSize[size]].flat()[0];
	for (const [severity, classes] of Object.entries(SEVERITY_BADGE)) {
		const [, hue, step, on] = /^bg-(\w+)-(\d+) text-(\w+)$/.exec(classes);
		variables[severity.toLowerCase()] = colors[hue][step];
		variables[`on-${severity.toLowerCase()}`] = colors[on];
	}
	return `@layer marasi{:root{${Object.entries(variables)
		.map(([name, value]) => `--m-${name}:${value};`)
		.join("")}}}`;
}
