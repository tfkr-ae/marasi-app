import { test } from "node:test";
import assert from "node:assert/strict";
import { hiddenBarParts } from "./responseBar.js";

const widths = { browser: 90, chef: 12, length: 60, mode: 97, time: 60 };
const fit = (available, over = {}) => hiddenBarParts({ available, base: 40, gap: 12, menu: 28, widths, ...over });

test("everything shows when it fits", () => {
	assert.deepEqual(fit(398), []);
});

test("parts give way in order, counting the ⋯ button they make room for", () => {
	assert.deepEqual(fit(397), ["browser"]);
	assert.deepEqual(fit(332), ["browser", "chef"]);
	assert.deepEqual(fit(308), ["browser", "chef", "time"]);
	assert.deepEqual(fit(248), ["browser", "chef", "time", "mode"]);
	assert.deepEqual(fit(100), ["browser", "chef", "time", "mode", "length"]);
});

test("a width rounded down to whole pixels still has its room", () => {
	// At X-Large the parts came to half a pixel more than they measured, and the page got a scrollbar.
	assert.deepEqual(fit(395), ["browser"]);
});

test("Prettify and Wrap lines give way last", () => {
	const all = { ...widths, toggles: 56 };
	assert.deepEqual(fit(176, { widths: all }), ["browser", "chef", "time", "mode", "length"]);
	assert.deepEqual(fit(100, { widths: all }), ["browser", "chef", "time", "mode", "length", "toggles"]);
});

test("a part the bar doesn't have is never listed", () => {
	assert.deepEqual(fit(100, { widths: { time: 80 } }), ["time"]);
});
