import { test } from "node:test";
import assert from "node:assert/strict";
import { COLUMNS } from "./columnLayout.js";
import { columnMenuItems, dragView, dropSpot, hidMessage, highestNumber, isDoublePress } from "./columnTable.js";

test("the toast names the columns a drag hid, Badges by name", () => {
  assert.equal(hidMessage(["protocol", "size"], COLUMNS), "Hid Proto, Size");
  assert.equal(hidMessage(["badges"], COLUMNS), "Hid Badges");
});

// Header cells left to right, the dragged one already left out.
const CELLS = [
  { key: "number", left: 0, right: 40 },
  { key: "host", left: 40, right: 140 },
  { key: "path", left: 140, right: 400 },
];

test("a header dropped left of a cell's middle goes before it", () => {
  assert.deepEqual(dropSpot(CELLS, 10), { before: "number", markX: 0 });
  assert.deepEqual(dropSpot(CELLS, 89), { before: "host", markX: 40 });
  assert.deepEqual(dropSpot(CELLS, 91), { before: "path", markX: 140 });
});

test("a header dropped past the last cell's middle goes last", () => {
  assert.deepEqual(dropSpot(CELLS, 300), { before: null, markX: 400 });
});

test("the Columns menu lists every column in order, Path always on, columns without room marked", () => {
  const layout = { order: ["path", "host", "number", "badges", "time", "method", "status", "type", "size", "protocol"], hidden: ["time"], shares: {} };
  const items = columnMenuItems(layout, ["protocol"], COLUMNS);
  assert.deepEqual(items.slice(0, 2), [
    { key: "path", name: "Path", shown: true, required: true, noRoom: false },
    { key: "host", name: "Host", shown: true, required: false, noRoom: false },
  ]);
  assert.deepEqual(items.find((item) => item.key === "time"), { key: "time", name: "Time", shown: false, required: false, noRoom: false });
  assert.deepEqual(items.at(-1), { key: "protocol", name: "Protocol", shown: true, required: false, noRoom: true });
});

test("two presses on one border within 350ms are a double press", () => {
  assert.equal(isDoublePress({ border: 2, at: 1000 }, 2, 1300), true);
  assert.equal(isDoublePress({ border: 2, at: 1000 }, 2, 1400), false);
  assert.equal(isDoublePress({ border: 2, at: 1000 }, 3, 1100), false);
  assert.equal(isDoublePress(null, 2, 1100), false);
});

const SHOWN = ["number", "host", "path", "protocol"];
const START = { number: 3, host: 10, path: 30, protocol: 3.5 };

test("dragging a border right grows the column on its left and draws the guide on the border", () => {
  const view = dragView(START, SHOWN, 1, 2, COLUMNS);
  assert.deepEqual(view.shown, SHOWN);
  assert.equal(view.template, "3.000rem 12.000rem 28.000rem 3.500rem");
  assert.equal(view.guide, 15);
  assert.equal(view.taker, "host");
});

test("a column a drag collapses drops out of the drawn columns", () => {
  // Path gives down to its 6rem minimum, then Proto, the lowest ranked, collapses.
  const view = dragView(START, SHOWN, 1, 27.5, COLUMNS);
  assert.deepEqual(view.shown, ["number", "host", "path"]);
  assert.equal(view.template, "3.000rem 37.500rem 6.000rem");
});

const page = (...numbers) => numbers.map((Number) => ({ Number }));

test("# keeps the highest pair number seen in the results, so scrolling never narrows it", () => {
  let seen = highestNumber(null, "", page(1002, 1001, 1000));
  assert.equal(seen.largest, 1002);
  // Scrolled down: the window now holds only three-digit numbers.
  seen = highestNumber(seen, "", page(999, 998));
  assert.equal(seen.largest, 1002);
  seen = highestNumber(seen, "", page(1205));
  assert.equal(seen.largest, 1205);
});

test("other results start # over from their own pair numbers", () => {
  const live = highestNumber(null, "", page(12000));
  assert.equal(highestNumber(live, "host:a.test", page(40, 7)).largest, 40);
  assert.equal(highestNumber(null, "", []).largest, 0);
});
