import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { themeCss } from "./interfaceTheme.js";
import { tfkrTheme } from "./tfkr-theme.js";

test("an interface's variables are the theme file's colours, the app's text sizes and its severities", () => {
	const css = themeCss({ ...tfkrTheme.properties, "--color-primary-500": "1 2 3" });
	for (const variable of ["primary-500:rgb(1 2 3)", "surface-900:rgb(23 25 29)", "text-2xs:0.6875rem", "text-sm:0.875rem", "critical:#dc2626", "on-medium:#000"]) {
		assert.ok(css.includes(`--m-${variable};`), variable);
	}
});

test("every variable the styles use is set", () => {
	const styles = readFileSync(new URL("./src/lib/extensions/interface/sdk/styles.css", import.meta.url), "utf8");
	const set = new Set([...(themeCss(tfkrTheme.properties) + styles).matchAll(/(--[\w-]+):/g)].map(([, name]) => name));
	// The app sends these (theme.js).
	const sent = /^--m-(scale|highlight-[1-8])$/;
	const unset = [...styles.matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name).filter((name) => !set.has(name) && !sent.test(name));
	assert.deepEqual(unset, []);
});

test("the example extension shows every class of the styles", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const classes = new Set([...read("./src/lib/extensions/interface/sdk/styles.css").matchAll(/\.(m-[\w-]+)/g)].map(([, name]) => name));
  const web = "./interface-checks/extensions/example/web/";
  const shown = new Set([...(read(`${web}page.html`) + read(`${web}parts/look.html`)).matchAll(/class="([^"]*)"/g)].flatMap(([, names]) => names.split(" ")));
  assert.deepEqual([...classes].filter((name) => !shown.has(name)), []);
});
