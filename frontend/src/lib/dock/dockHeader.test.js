import { test } from "node:test";
import assert from "node:assert/strict";
import { fitTools, titleBarWidth } from "./dockHeader.js";

// Measured in the app: the Launchpad title bar (4 tools, +) at 320px.
const launchpad = (titleWidth, rem, icon = rem * 1.75) => ({ barWidth: 319, titleWidth, rem, icon, tools: 4, compact: 1 });

test("the title bar's width adds up as DockHeader draws it", () => {
  // At Default, 4 tools, +, rule and collapse beside a 95px title filled
  // the 319px bar but for its 1px spacer.
  assert.equal(titleBarWidth({ titleWidth: 95, rem: 16, icon: 28, shown: 4, menu: false, compact: 1 }), 318);
});

test("every tool stays in the title bar when they all fit", () => {
  assert.equal(fitTools(launchpad(95, 16)), 4);
  assert.equal(fitTools({ ...launchpad(80, 16), tools: 0 }), 0);
});

test("a larger text size moves the tools that don't fit into the ⋯ menu", () => {
  assert.equal(fitTools(launchpad(106, 18)), 1);
  assert.equal(fitTools(launchpad(116, 20)), 1);
  assert.equal(fitTools({ ...launchpad(116, 20), barWidth: 360 }), 2);
  assert.equal(fitTools({ ...launchpad(116, 20), barWidth: 400 }), 4);
});

test("what stays always fits, ⋯ included", () => {
  for (const [titleWidth, rem] of [
    [87, 14.4],
    [95, 16],
    [106, 18],
    [116, 20],
  ]) {
    const input = launchpad(titleWidth, rem);
    const shown = fitTools(input);
    const width = titleBarWidth({ ...input, shown, menu: shown < input.tools });
    assert.ok(width <= input.barWidth, `${rem}px: ${width} > ${input.barWidth}`);
  }
});

test("mobile's larger buttons move tools into the menu at Default", () => {
  // html.mobile draws the title bar's buttons 2.25rem (36px) wide.
  assert.equal(fitTools(launchpad(95, 16, 36)), 1);
});

test("a dock too narrow for any tool keeps none in the title bar", () => {
  assert.equal(fitTools({ ...launchpad(95, 16), barWidth: 150 }), 0);
});
