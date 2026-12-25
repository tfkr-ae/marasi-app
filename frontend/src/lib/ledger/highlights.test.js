import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeHighlightCount,
  ANY_HIGHLIGHT_TERM,
  DEFAULT_HIGHLIGHTS,
  effectivePalette,
  highlightTerm,
} from "./highlights.js";

const app = [
  { color: "#ef4444", label: "" },
  { color: "#f97316", label: "Auth" },
  { color: "#eab308", label: "Revisit" },
  { color: "#22c55e", label: "" },
  { color: "#06b6d4", label: "" },
  { color: "#3b82f6", label: "" },
  { color: "#a855f7", label: "" },
  { color: "#ec4899", label: "" },
];

test("an unlabelled highlight is called by its colour's name", () => {
  const palette = effectivePalette(app);
  assert.equal(palette[0].label, "Red");
  assert.equal(palette[0].scope, null);
});

test("an app label wins over the colour's name", () => {
  const palette = effectivePalette(app);
  assert.equal(palette[2].label, "Revisit");
  assert.equal(palette[2].scope, "app");
});

test("a project label wins over the app label", () => {
  const palette = effectivePalette(app, { 3: "IDOR candidate" });
  assert.equal(palette[2].label, "IDOR candidate");
  assert.equal(palette[2].scope, "project");
});

test("a blank label at either level falls through to the next", () => {
  const palette = effectivePalette(app, { 2: "   ", 4: "" });
  assert.equal(palette[1].label, "Auth");
  assert.equal(palette[3].label, "Green");
});

test("each highlight takes its colour from the app", () => {
  const recoloured = app.map((h, i) => (i === 5 ? { ...h, color: "#000080" } : h));
  const palette = effectivePalette(recoloured);
  assert.deepEqual(
    palette.map((h) => h.number),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.equal(palette[5].color, "#000080");
  assert.equal(palette[5].label, "Blue");
});

test("before the app config loads, the palette is the defaults", () => {
  const palette = effectivePalette(undefined);
  assert.deepEqual(
    palette.map((h) => [h.color, h.label]),
    DEFAULT_HIGHLIGHTS.map((h) => [h.color, h.name]),
  );
});

test("the menu's query terms: any highlight, then one per number", () => {
  assert.equal(ANY_HIGHLIGHT_TERM, "highlight:*");
  assert.equal(highlightTerm(3), "highlight = 3");
});

test("the badge counts highlight terms that are conditions of their own", () => {
  assert.equal(activeHighlightCount(""), 0);
  assert.equal(activeHighlightCount('highlight = 3 AND host = "a"'), 1);
  assert.equal(activeHighlightCount("highlight:* AND highlight = 2 AND highlight = 7"), 3);
  assert.equal(activeHighlightCount('note:"highlight = 3"'), 0);
});
