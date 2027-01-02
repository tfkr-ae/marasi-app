import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { themeCss } from "./interfaceTheme.js";
import { tfkrTheme } from "./tfkr-theme.js";
import { RAIL_ICON_NAMES } from "./src/lib/extensions/interface/iconNames.js";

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

// The skill's class list for authors, which the starter has a copy of.
test("the class list has every class and variable of the styles, and no other", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const list = read("../skills/marasi-rig-ui/references/styles.md");
  const css = themeCss(tfkrTheme.properties) + read("./src/lib/extensions/interface/sdk/styles.css");
  const rows = list.split("\n").filter((line) => line.startsWith("|")).map((line) => line.split("|")[1]);
  const listed = (pattern) => [...new Set(rows.flatMap((row) => [...row.matchAll(pattern)].map(([, name]) => name)))].sort();
  const made = (pattern) => [...new Set([...css.matchAll(pattern)].map(([, name]) => name))].sort();
  assert.deepEqual(listed(/`(m-[\w-]+)`/g), made(/\.(m-[\w-]+)/g));

  const ramp = /^--m-(\w+)-\d+$/;
  const variables = made(/(--m-[\w-]+):/g);
  assert.deepEqual(listed(/`(--m-[\w-]+)`/g).filter((name) => !/^--m-(scale|highlight-[18])$/.test(name)), variables.filter((name) => !ramp.test(name)));
  const ramps = new Set(variables.filter((name) => ramp.test(name)).map((name) => ramp.exec(name)[1]));
  assert.deepEqual([.../A ramp is (.*)\./.exec(list)[1].matchAll(/`(\w+)`/g)].map(([, name]) => name).sort(), [...ramps].sort());
});

test("the skill and starter copies of the types and the class list are up to date", () => {
  for (const [copy, original] of [
    ["skills/marasi-rig-ui/references/marasi.d.ts", "frontend/src/lib/extensions/interface/sdk/marasi.d.ts"],
    ["skills/marasi-rig-ui/references/starter/marasi.d.ts", "frontend/src/lib/extensions/interface/sdk/marasi.d.ts"],
    ["skills/marasi-rig-ui/references/starter/styles.md", "skills/marasi-rig-ui/references/styles.md"],
  ]) {
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    assert.ok(read(copy) === read(original), `run: cp ${original} ${copy}`);
  }
});

test("the example extension shows every class of the styles", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const classes = new Set([...read("./src/lib/extensions/interface/sdk/styles.css").matchAll(/\.(m-[\w-]+)/g)].map(([, name]) => name));
  const web = "./interface-checks/extensions/example/web/";
  const shown = new Set([...(read(`${web}page.html`) + read(`${web}parts/look.html`)).matchAll(/class="([^"]*)"/g)].flatMap(([, names]) => names.split(" ")));
  assert.deepEqual([...classes].filter((name) => !shown.has(name)), []);
});

test("the skill guide lists every supported rail.icon and keeps every relative link inside the skill", () => {
  const skillRoot = fileURLToPath(new URL("../skills/marasi-rig-ui", import.meta.url));
  const guide = readFileSync(path.join(skillRoot, "references/guide.md"), "utf8");
  const iconBlock = /Supported `rail\.icon` names[^\n]*:\n\n([^\n]+)/.exec(guide);
  assert.ok(iconBlock, "expected supported rail.icon list in references/guide.md");
  const listedIcons = [...iconBlock[1].matchAll(/`([a-z0-9-]+)`/g)].map(([, name]) => name);
  assert.equal(new Set(listedIcons).size, listedIcons.length, "duplicate icon names in references/guide.md");
  assert.deepEqual([...listedIcons].sort(), [...RAIL_ICON_NAMES].sort());

  const markdownFiles = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return markdownFiles(full);
      return entry.name.endsWith(".md") ? [full] : [];
    });

  for (const file of markdownFiles(skillRoot)) {
    const content = readFileSync(file, "utf8");
    for (const [, rawTarget] of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = rawTarget.trim().split("#")[0];
      if (!target || /^(https?:|mailto:)/.test(target)) continue;
      const resolved = path.resolve(path.dirname(file), target);
      const rel = path.relative(skillRoot, resolved);
      assert.ok(rel !== ".." && !rel.startsWith(`..${path.sep}`), `${path.relative(skillRoot, file)}: link "${rawTarget}" escapes skills/marasi-rig-ui/`);
      assert.ok(existsSync(resolved), `${path.relative(skillRoot, file)}: link "${rawTarget}" does not exist`);
    }
  }
});

test("splitters disable text selection on the divider and on the body while dragging", () => {
  const styles = readFileSync(new URL("./src/lib/extensions/interface/sdk/styles.css", import.meta.url), "utf8");
  const rule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(styles);
    assert.ok(match, `missing CSS rule for ${selector}`);
    return match[1];
  };
  for (const selector of [
    ".m-splitter-h",
    ".m-splitter-v",
    'body:has(.m-splitter-h[data-dragging="true"], .m-splitter-v[data-dragging="true"])',
  ]) {
    const body = rule(selector);
    assert.match(body, /-webkit-user-select:\s*none;/, `${selector} should set -webkit-user-select: none`);
    assert.match(body, /(?:^|[;\s])user-select:\s*none;/, `${selector} should set user-select: none`);
  }
});
