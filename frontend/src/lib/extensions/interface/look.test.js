// The app's look in an interface: what `ui.theme` says, and what it wears.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writable } from "svelte/store";
import { openInterface } from "./testKit.js";
import { themeOf } from "./theme.js";

const COLORS = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7", "#ec4899"];
const palette = COLORS.map((color, i) => ({ number: i + 1, color, label: `Label ${i}` }));
const themed = (changes = {}) => themeOf({ light: false, scale: 1, palette, compact: false, ...changes });

test("ui.theme is there at once, follows the app, and tells on_theme only of changes", async (t) => {
  const theme = writable(themed());
  const kit = await openInterface({ theme: themed(), app: { theme }, handOver: false });
  t.after(kit.close);
  const { ui } = kit.marasi;
  const highlights = { 1: "#ef4444", 2: "#f97316", 3: "#eab308", 4: "#22c55e", 5: "#06b6d4", 6: "#3b82f6", 7: "#a855f7", 8: "#ec4899" };
  assert.deepEqual(ui.theme, { mode: "dark", text_scale: 1, highlights, compact: false });

  const heard = [];
  const stop = ui.on_theme((now) => heard.push([now.mode, now.text_scale, now.compact, now === ui.theme]));
  kit.hand();
  await kit.marasi.ready();
  assert.deepEqual(heard, []);
  theme.set(themed({ light: true, scale: 1.125, compact: true }));
  // The same again, as when a project's highlight labels load.
  theme.set(themed({ light: true, scale: 1.125, compact: true }));
  await kit.marasi.log("in order");
  assert.deepEqual(heard, [["light", 1.125, true, true]]);
  assert.equal(kit.win.document.documentElement.dataset.mTheme, "light");
  assert.match(kit.win.document.look.textContent, /--m-scale:1\.125;--m-highlight-1:#ef4444;/);

  stop();
  theme.set(themed());
  await kit.marasi.log("in order");
  assert.equal(heard.length, 1);
  assert.equal(ui.theme.mode, "dark");
  assert.throws(() => ui.on_theme(), TypeError);
});

test("a change made while it loaded is there once it is ready", async (t) => {
  const kit = await openInterface({ theme: themed(), app: { theme: writable(themed({ light: true })) } });
  t.after(kit.close);
  await kit.marasi.ready();
  assert.equal(kit.marasi.ui.theme.mode, "light");
});
