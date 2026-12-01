// What the desktop Ledger table (LedgerTable.svelte) needs beside the
// column layout model (columnLayout.js): the drag toast's text, the drag's
// grid template, where a header drop lands, the Columns menu's rows and
// the double-press on a border. Plain functions, so they load under node.
import { trade } from "./columnLayout.js";

/** The toast after a drag hid columns: "Hid Proto, Size". */
export function hidMessage(hid, columns) {
  return `Hid ${hid.map((key) => columns[key].label || columns[key].name).join(", ")}`;
}

/**
 * Where a header dragged to `x` drops, among the other header `cells`
 * ({ key, left, right }, left to right, in px): before the first cell whose
 * middle is right of `x`, else last (`before` null). `markX` is where the
 * drop marker draws.
 */
export function dropSpot(cells, x) {
  for (const cell of cells) {
    if (x < (cell.left + cell.right) / 2) return { before: cell.key, markX: cell.left };
  }
  return { before: null, markX: cells.at(-1)?.right ?? 0 };
}

/**
 * The Columns menu's rows, in the layout's order: each column's name,
 * whether it is shown (checked), `required` (Path, always checked) and
 * `noRoom` when it is shown but hidden for room (`squeezed`, from `fit`).
 */
export function columnMenuItems(layout, squeezed, columns) {
  return layout.order.map((key) => ({
    key,
    name: columns[key].name,
    shown: !layout.hidden.includes(key),
    required: Boolean(columns[key].required),
    noRoom: squeezed.includes(key),
  }));
}

/** How close two presses on one border are to count as a double-click, in ms. */
export const DOUBLE_PRESS_MS = 350;

/** True when a press on border `border` at `at` ms follows `last` ({ border, at }) closely enough. */
export function isDoublePress(last, border, at) {
  return Boolean(last) && last.border === border && at - last.at < DOUBLE_PRESS_MS;
}

/**
 * True when a drag on the border after shown column `i` of `widths` (the
 * fitted widths) can change anything, either way. A border between two
 * capped columns both at their widest can't: neither side can take width.
 * Such a border shows no resize cursor and lets the header take its press.
 */
export function canResize(widths, shown, i, columns) {
  // The last column has no border after it.
  if (i < 0 || i >= shown.length - 1) return false;
  const FAR = 1e6;
  return [FAR, -FAR].some((delta) => {
    const moved = trade(widths, shown, i, delta, columns).widths;
    return shown.some((key) => Math.abs(moved[key] - widths[key]) > 0.01);
  });
}

/**
 * What the table draws while the border after shown column `i` is dragged
 * `delta` rem from `start` (the fitted widths when the drag began): the
 * columns still wider than nothing, their widths and grid template, the
 * column that takes the width (`taker`, for `settle`) and the border's x in
 * rem (`guide`).
 */
export function dragView(start, shown, i, delta, columns) {
  const { widths, taker } = trade(start, shown, i, delta, columns);
  const drawn = shown.filter((key) => widths[key] > 0);
  const guide = shown.slice(0, i + 1).reduce((sum, key) => sum + widths[key], 0);
  return {
    shown: drawn,
    widths,
    template: drawn.map((key) => `${widths[key].toFixed(3)}rem`).join(" "),
    taker,
    guide,
  };
}

/**
 * The highest pair number in results `key` (the query they ran) seen so
 * far, as { key, largest }, from `last` and the loaded `rows`. The table's
 * window loads and drops pages as it scrolls, so # is sized from this
 * rather than the window: it never narrows while the same results scroll
 * (a sort keeps it too), and starts over for other results.
 */
export function highestNumber(last, key, rows) {
  const loaded = rows.reduce((max, row) => Math.max(max, row.Number || 0), 0);
  return { key, largest: last?.key === key ? Math.max(last.largest, loaded) : loaded };
}
