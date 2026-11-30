import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COLUMNS,
  FLOOR,
  PHONE_COLUMNS,
  capsFor,
  defaultLayout,
  defaultPhoneLayout,
  fit,
  fitNumber,
  fitTo,
  move,
  readLayout,
  resetWidths,
  setShown,
  settle,
  trade,
  withCaps,
} from "./columnLayout.js";

const sum = (widths, keys = Object.keys(widths)) =>
  keys.reduce((total, key) => total + widths[key], 0);
const near = (actual, expected, message) =>
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `${message ?? ""} wanted ${expected}, got ${actual}`,
  );

test("the shown columns fill the width, split by share", () => {
  const layout = {
    order: ["host", "path"],
    hidden: [],
    shares: { host: 1, path: 3 },
  };

  const fitted = fit(layout, 40);

  assert.deepEqual(fitted.shown, ["host", "path"]);
  near(fitted.widths.host, 10);
  near(fitted.widths.path, 30);
  assert.equal(fitted.template, "10.0000rem 30.0000rem");
});

test("a narrowing width hides columns by rank, Proto first, and Path never", () => {
  const ranks = [];
  let last = [];
  for (let width = 120; width >= 4; width -= 0.5) {
    const { squeezed, shown, widths } = fit(defaultLayout(), width);
    if (squeezed.length > last.length)
      ranks.push(squeezed[squeezed.length - 1]);
    last = squeezed;
    if (shown.length > 1) near(sum(widths), width, `at ${width}rem`);
  }

  assert.deepEqual(ranks, [
    "protocol",
    "size",
    "type",
    "time",
    "number",
    "method",
    "host",
    "status",
    "badges",
  ]);
  assert.deepEqual(fit(defaultLayout(), 4).shown, ["path"]);
});

test("a column that no longer fits comes back when there is room", () => {
  assert.ok(fit(defaultLayout(), 30).squeezed.includes("protocol"));
  assert.deepEqual(fit(defaultLayout(), 120).squeezed, []);
});

test("no shown column falls below its comfortable minimum", () => {
  const { shown, widths } = fit(defaultLayout(), 45);

  for (const key of shown)
    assert.ok(
      widths[key] >= COLUMNS[key].min - 1e-9,
      `${key} at ${widths[key]}`,
    );
});

test("a capped column stops at its widest value and the uncapped columns take the rest", () => {
  const columns = withCaps(COLUMNS, { status: 3.5, method: 4 });

  const { widths } = fit(defaultLayout(), 160, columns);

  near(widths.status, 3.5);
  near(widths.method, 4);
  near(widths.path / widths.host, COLUMNS.path.share / COLUMNS.host.share);
  near(sum(widths), 160);
});

test("a cap never sits below the comfortable minimum", () => {
  const columns = withCaps(COLUMNS, { status: 2 });

  assert.equal(columns.status.max, COLUMNS.status.min);
  assert.equal(columns.status.min, COLUMNS.status.min);
});

test("caps are each value's widest format or its label with a sort arrow, plus padding", () => {
  // 8px a character in a cell, 10px in the header, an arrow 6px; 16px to the rem.
  const textWidth = (text, where) =>
    where === "header"
      ? text === "↓"
        ? 6
        : text.length * 10
      : text.length * 8;

  const caps = capsFor(COLUMNS, { largest: 12345, remPx: 16, textWidth });

  assert.equal(caps.number, (5 * 8 + 14) / 16); // "88888" wider than "#↓"
  assert.equal(caps.status, (6 * 10 + 6 + 2 + 14) / 16); // "Status↓" wider than "888"
  assert.equal(caps.size, (8 * 8 + 14) / 16); // "888.8 MB"
  assert.equal(caps.badges, (3 * 14 + 11) / 16);
  assert.equal(caps.host, undefined);
});

test("# is sized to the highest pair number and shows whole or not at all", () => {
  const small = fitNumber(COLUMNS, 9);
  const large = fitNumber(COLUMNS, 1_234_567);
  assert.ok(large.number.min > small.number.min);

  const layout = { ...defaultLayout(), shares: { number: 0.5 } };
  for (let width = 60; width >= 10; width -= 0.25) {
    const { widths, shown } = fit(layout, width, large);
    if (shown.includes("number"))
      assert.ok(
        widths.number >= large.number.min - 1e-9,
        `# cut at ${width}rem`,
      );
  }
});

// Dragging the boundary after Host to the right: Host takes, the columns
// after it give. Minimums: Path 6, Status 3, Size 3, Proto 2.5.
const shown = ["host", "path", "status", "size", "protocol"];
const start = { host: 10, path: 20, status: 4, size: 5, protocol: 4 };
const drag = (delta) => trade(start, shown, 0, delta).widths;

test("a drag first shrinks each column, nearest first, to its comfortable minimum", () => {
  assert.deepEqual(drag(10), {
    host: 20,
    path: 10,
    status: 4,
    size: 5,
    protocol: 4,
  });
  assert.deepEqual(drag(16), {
    host: 26,
    path: 6,
    status: 3,
    size: 4,
    protocol: 4,
  });
});

test("then it collapses the lowest-ranked column toward nothing, then the next", () => {
  assert.deepEqual(drag(20.5), {
    host: 30.5,
    path: 6,
    status: 3,
    size: 3,
    protocol: 0.5,
  });
  assert.deepEqual(drag(23), {
    host: 33,
    path: 6,
    status: 3,
    size: 1,
    protocol: 0,
  });
  assert.deepEqual(drag(27), {
    host: 37,
    path: 6,
    status: 0,
    size: 0,
    protocol: 0,
  });
});

test("then it squeezes what is left down to the floor, and the boundary stops there", () => {
  assert.deepEqual(drag(29), {
    host: 39,
    path: 4,
    status: 0,
    size: 0,
    protocol: 0,
  });
  assert.deepEqual(drag(40), {
    host: 41.25,
    path: FLOOR,
    status: 0,
    size: 0,
    protocol: 0,
  });
});

test("the boundary stays under the pointer and the total never changes", () => {
  for (let delta = -10; delta <= 31.25; delta += 0.25) {
    const widths = drag(delta);
    near(widths.host, start.host + delta, `host at ${delta}`);
    near(sum(widths), sum(start), `total at ${delta}`);
  }
});

test("dragging back within the same drag brings collapsed columns back", () => {
  assert.equal(drag(27).protocol, 0);
  assert.deepEqual(drag(5), {
    host: 15,
    path: 15,
    status: 4,
    size: 5,
    protocol: 4,
  });
});

test("# drops out whole once the drag covers half its width", () => {
  const twoColumns = (delta) =>
    trade({ number: 3, host: 10 }, ["number", "host"], 0, delta).widths;

  assert.deepEqual(twoColumns(-0.75), { number: 2.25, host: 10.75 });
  assert.deepEqual(twoColumns(-1.8), { number: 2.25, host: 10.75 });
  assert.deepEqual(twoColumns(-1.9), { number: 0, host: 13 });
});

test("a capped column being widened stops at its cap, and the boundary with it", () => {
  const columns = withCaps(COLUMNS, { status: 4.5 });

  const { widths, taker } = trade(
    { status: 3.5, path: 20 },
    ["status", "path"],
    0,
    3,
    columns,
  );

  assert.equal(taker, "status");
  assert.deepEqual(widths, { status: 4.5, path: 19 });
});

test("fitting to content takes from the uncapped columns first", () => {
  const columns = withCaps(COLUMNS, { status: 10, method: 5 });
  const begin = { status: 4, method: 5, host: 10, path: 20 };

  const plain = trade(
    begin,
    ["status", "method", "host", "path"],
    0,
    2,
    columns,
  ).widths;
  const uncapped = trade(
    begin,
    ["status", "method", "host", "path"],
    0,
    2,
    columns,
    { uncappedFirst: true },
  ).widths;

  assert.deepEqual(plain, { status: 6, method: 3.5, host: 9.5, path: 20 });
  assert.deepEqual(uncapped, { status: 6, method: 5, host: 8, path: 20 });
});

test("when a drag ends, collapsed columns hide and their room goes to the taker", () => {
  const { widths, taker } = trade(start, shown, 0, 20.5);
  const layout = { order: [...shown], hidden: [], shares: {} };

  const done = settle(layout, widths, shown, taker);

  assert.deepEqual(done.hid, ["protocol"]);
  assert.deepEqual(done.layout.hidden, ["protocol"]);
  assert.deepEqual(done.layout.shares, {
    host: 31,
    path: 6,
    status: 3,
    size: 3,
  });
});

test("after a drag nothing else moves: each shown column's share is its width", () => {
  const { widths, taker } = trade(start, shown, 0, 12);
  const { layout } = settle(
    { order: [...shown], hidden: [], shares: {} },
    widths,
    shown,
    taker,
  );

  const fitted = fit(layout, sum(start));

  for (const key of shown) near(fitted.widths[key], widths[key], key);
});

test("# collapsed by a drag hides as a whole", () => {
  const { widths, taker } = trade(
    { number: 3, host: 10 },
    ["number", "host"],
    0,
    -1.9,
  );

  const done = settle(
    { order: ["number", "host"], hidden: [], shares: {} },
    widths,
    ["number", "host"],
    taker,
  );

  assert.deepEqual(done.hid, ["number"]);
  assert.deepEqual(done.layout.shares, { host: 13 });
});

test("a column dragged below its minimum counts at that width when the window narrows", () => {
  const dragged = { ...defaultLayout(), shares: { host: 2 } };

  assert.deepEqual(fit(defaultLayout(), 32).squeezed, ["protocol"]);
  assert.deepEqual(fit(dragged, 32).squeezed, []);
});

const ratios = (widths, keys) =>
  keys.map((key) => widths[key] / widths[keys[0]]);

test("hiding a column gives its share to the others in proportion", () => {
  const layout = {
    ...defaultLayout(),
    shares: { host: 12, path: 40, type: 8 },
  };
  const before = fit(layout, 120);

  const after = fit(setShown(layout, "type", false), 120);

  assert.equal(after.shown.includes("type"), false);
  const loose = ["host", "path"];
  ratios(after.widths, loose).forEach((ratio, n) =>
    near(ratio, ratios(before.widths, loose)[n]),
  );
  near(sum(after.widths), 120);
});

test("showing a column gives it its default share and the others shrink in proportion", () => {
  const layout = {
    ...defaultLayout(),
    hidden: ["type"],
    shares: { host: 12, path: 40, type: 20 },
  };
  const before = fit(layout, 120);

  const shownAgain = setShown(layout, "type", true);
  const after = fit(shownAgain, 120);

  assert.deepEqual(shownAgain.hidden, []);
  assert.equal(shownAgain.shares.type, undefined);
  const loose = ["host", "path"];
  ratios(after.widths, loose).forEach((ratio, n) =>
    near(ratio, ratios(before.widths, loose)[n]),
  );
  near(after.widths.type / after.widths.host, COLUMNS.type.share / 12);
});

test("Path can't be hidden", () => {
  assert.deepEqual(setShown(defaultLayout(), "path", false), defaultLayout());
});

test("a column moves to sit before another, or last", () => {
  assert.deepEqual(move(["a", "b", "c", "d"], "d", "b"), ["a", "d", "b", "c"]);
  assert.deepEqual(move(["a", "b", "c", "d"], "a", null), ["b", "c", "d", "a"]);
});

test("Reset widths keeps the order and the hidden columns", () => {
  const layout = {
    order: ["path", "host"],
    hidden: ["size"],
    shares: { host: 3 },
  };

  assert.deepEqual(resetWidths(layout), {
    order: ["path", "host"],
    hidden: ["size"],
    shares: {},
  });
});

test("fitting a column to its content grows it from the uncapped columns first", () => {
  const columns = withCaps(COLUMNS, { method: 5, status: 4 });
  const layout = {
    order: ["host", "method", "status", "path"],
    hidden: [],
    shares: { host: 10, method: 4, status: 4, path: 20 },
  };
  const fitted = fit(layout, 38, columns);

  const { layout: next, hid } = fitTo(layout, fitted, 1, 5, columns);

  assert.deepEqual(hid, []);
  assert.deepEqual(next.shares, { host: 10, method: 5, status: 4, path: 19 });
});

test("fitting a column to its content gives the room it frees to the nearest uncapped column", () => {
  const layout = {
    order: ["status", "type", "host", "path"],
    hidden: [],
    shares: { status: 3, type: 10, host: 10, path: 20 },
  };
  const fitted = fit(layout, 43);

  const { layout: next } = fitTo(layout, fitted, 1, 6);

  assert.deepEqual(next.shares, { status: 3, type: 6, host: 14, path: 20 });
});

test("the phone starts with #, Badges, Method, Host, Path and Status", () => {
  const { shown } = fit(defaultPhoneLayout(), 40, PHONE_COLUMNS);

  assert.deepEqual(shown, [
    "number",
    "badges",
    "method",
    "host",
    "path",
    "status",
  ]);
});

test("at 320px the phone hides # for room first", () => {
  const { squeezed } = fit(
    defaultPhoneLayout(),
    20,
    fitNumber(PHONE_COLUMNS, 4821),
  );

  assert.deepEqual(squeezed, ["number"]);
});

test("a stored layout reads back as it was saved", () => {
  const layout = {
    order: Object.keys(COLUMNS).reverse(),
    hidden: ["size"],
    shares: { host: 7.5 },
  };

  assert.deepEqual(
    readLayout(JSON.parse(JSON.stringify(layout)), defaultLayout),
    layout,
  );
});

test("nothing stored, or something unreadable, reads as the default", () => {
  for (const raw of [
    null,
    undefined,
    "columns",
    3,
    [],
    {},
    { order: [] },
    { order: "path" },
  ]) {
    assert.deepEqual(
      readLayout(raw, defaultPhoneLayout),
      defaultPhoneLayout(),
      JSON.stringify(raw),
    );
  }
});

test("a stored layout drops what it can't use and keeps the rest", () => {
  const raw = {
    order: ["path", "nonsense", "path", "host"],
    hidden: ["path", "host", "gone", 4],
    shares: { host: 9, path: -1, size: "wide", type: Infinity, gone: 3 },
  };

  const layout = readLayout(raw, defaultLayout);

  assert.deepEqual(layout.order, [
    "path",
    "host",
    "number",
    "badges",
    "time",
    "method",
    "status",
    "type",
    "size",
    "protocol",
  ]);
  assert.deepEqual(layout.hidden, ["host"]);
  assert.deepEqual(layout.shares, { host: 9 });
});
