// The Ledger's column layout (GLOSSARY: Column layout): which columns show,
// in what order and how wide, and how they fit a width with no sideways
// scroll. Plain functions; the table measures and draws, this decides.
// A layout is { order, hidden, shares }; widths are in rem.

/**
 * Each column's default share of the table and its comfortable minimum in
 * rem. A share is a weight: the shown columns split the table's width by
 * their shares, none below its minimum. A `capped` column never grows past
 * its widest value (`max`, measured in the page and set by `withCaps`); the
 * room it can't use goes to Host, Path and Type. `exact` (the pair number)
 * shows whole or not at all. `required` columns can't be hidden.
 */
export const COLUMNS = Object.freeze({
  number: {
    label: "#",
    name: "Number",
    share: 3.25,
    min: 2.25,
    exact: true,
    capped: true,
    align: "right",
    sort: "number",
  },
  badges: { label: "", name: "Badges", share: 3.25, min: 2.5, capped: true },
  time: {
    label: "Time",
    name: "Time",
    share: 4.375,
    min: 3.5,
    capped: true,
    sample: "88:88:88",
    sort: "requested_at",
  },
  method: {
    label: "Method",
    name: "Method",
    share: 5,
    min: 3.5,
    capped: true,
    sample: "OPTIONS",
    sort: "method",
  },
  host: { label: "Host", name: "Host", share: 10.625, min: 4, sort: "host" },
  path: {
    label: "Path",
    name: "Path",
    share: 30,
    min: 6,
    required: true,
    sort: "path",
  },
  status: {
    label: "Status",
    name: "Status",
    share: 3.75,
    min: 3,
    capped: true,
    sample: "888",
    align: "right",
    sort: "status_code",
  },
  type: {
    label: "Type",
    name: "Type",
    share: 7.5,
    min: 3,
    sort: "content_type",
  },
  size: {
    label: "Size",
    name: "Size",
    share: 3.875,
    min: 3,
    capped: true,
    sample: "888.8 MB",
    align: "right",
    sort: "length",
  },
  protocol: {
    label: "Proto",
    name: "Protocol",
    share: 3.5,
    min: 2.5,
    capped: true,
    sample: "h2→1.1",
    sort: "client_protocol",
  },
});

export const DEFAULT_ORDER = Object.freeze(Object.keys(COLUMNS));

/** Which shown column hides first when their minimums don't fit. Path never does. */
export const HIDE_RANK = Object.freeze([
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

/**
 * A phone's columns: the same columns with smaller shares for Path and Host,
 * so the short columns get their room.
 */
export const PHONE_COLUMNS = Object.freeze({
  ...COLUMNS,
  host: { ...COLUMNS.host, share: 7 },
  path: { ...COLUMNS.path, share: 10 },
  method: { ...COLUMNS.method, share: 3.5 },
  status: { ...COLUMNS.status, share: 3 },
  number: { ...COLUMNS.number, share: 3 },
});

/** The desktop's starting layout: every column, in order, at its default share. */
export const defaultLayout = () => ({
  order: [...DEFAULT_ORDER],
  hidden: [],
  shares: {},
});

/** The phone's starting layout: Time, Type, Size and Proto hidden. */
export const defaultPhoneLayout = () => ({
  order: [...DEFAULT_ORDER],
  hidden: ["time", "type", "size", "protocol"],
  shares: {},
});

/**
 * A stored layout (from the app config) as a layout: unknown columns and
 * repeats dropped, columns it doesn't name added at the end, a required
 * column never hidden, and only finite positive shares kept. Nothing stored,
 * or nothing usable, reads as `initial()`.
 */
export function readLayout(raw, initial, columns = COLUMNS) {
  const known = (key) => typeof key === "string" && Object.hasOwn(columns, key);
  const order = Array.isArray(raw?.order)
    ? [...new Set(raw.order.filter(known))]
    : [];
  if (!order.length) return initial();
  for (const key of Object.keys(columns))
    if (!order.includes(key)) order.push(key);
  const hidden = Array.isArray(raw.hidden)
    ? [
        ...new Set(
          raw.hidden.filter((key) => known(key) && !columns[key].required),
        ),
      ]
    : initial().hidden;
  const shares = {};
  for (const [key, share] of Object.entries(
    raw.shares && typeof raw.shares === "object" ? raw.shares : {},
  )) {
    if (
      known(key) &&
      typeof share === "number" &&
      Number.isFinite(share) &&
      share > 0
    )
      shares[key] = share;
  }
  return { order, hidden, shares };
}

/** Shows or hides `key`. A shown column starts at its default share; a required one can't hide. */
export function setShown(layout, key, on, columns = COLUMNS) {
  if (on) {
    const shares = { ...layout.shares };
    delete shares[key];
    return {
      ...layout,
      hidden: layout.hidden.filter((k) => k !== key),
      shares,
    };
  }
  if (columns[key].required || layout.hidden.includes(key)) return layout;
  return { ...layout, hidden: [...layout.hidden, key] };
}

/** The layout with every column back at its default share, its order and hidden columns kept. */
export const resetWidths = (layout) => ({ ...layout, shares: {} });

/** Moves `key` to sit before `before` (or last when null) in the order. */
export function move(order, key, before) {
  const rest = order.filter((k) => k !== key);
  const at = before == null ? rest.length : rest.indexOf(before);
  rest.splice(at < 0 ? rest.length : at, 0, key);
  return rest;
}

/** How narrow a drag can make any column, in rem: 28px at the default text size. */
export const FLOOR = 1.75;

export const shareOf = (layout, key, columns = COLUMNS) =>
  layout.shares[key] ?? columns[key].share;

/**
 * The narrowest a drag can leave `key`: FLOOR, or its minimum for an
 * `exact` column, whose value must never be cut off.
 */
export const dragFloor = (key, columns = COLUMNS) =>
  columns[key].exact ? columns[key].min : FLOOR;

/**
 * The narrowest a column gets when the width narrows before columns hide:
 * its comfortable minimum, or less when the researcher dragged it narrower
 * (its share is then its width), never below FLOOR.
 */
export const floorOf = (layout, key, columns = COLUMNS) =>
  columns[key].exact
    ? columns[key].min
    : Math.max(
        FLOOR,
        Math.min(columns[key].min, shareOf(layout, key, columns)),
      );

/**
 * Splits `available` rem between `shown` by share. A column that would fall
 * below its floor or rise above its max is pinned there and the rest are
 * re-split, until nothing moves.
 */
function split(layout, shown, available, columns) {
  const pinned = new Map();
  for (let round = 0; round <= shown.length; round++) {
    const loose = shown.filter((key) => !pinned.has(key));
    const free =
      available - [...pinned.values()].reduce((sum, width) => sum + width, 0);
    const total = loose.reduce(
      (sum, key) => sum + shareOf(layout, key, columns),
      0,
    );
    const widths = {};
    for (const key of shown) {
      widths[key] = pinned.has(key)
        ? pinned.get(key)
        : total > 0
          ? (shareOf(layout, key, columns) / total) * free
          : 0;
    }
    let changed = false;
    for (const key of loose) {
      const floor = floorOf(layout, key, columns);
      const max = columns[key].max ?? Infinity;
      if (widths[key] < floor) pinned.set(key, floor);
      else if (widths[key] > max) pinned.set(key, max);
      else continue;
      changed = true;
    }
    if (!changed || !loose.length) return widths;
  }
  return Object.fromEntries(
    shown.map((key) => [key, pinned.get(key) ?? floorOf(layout, key, columns)]),
  );
}

/**
 * Fits the layout into `available` rem. Returns the shown columns in order,
 * those hidden for room (`squeezed`, by HIDE_RANK, when the floors don't
 * fit), each shown column's width and the grid template.
 */
export function fit(layout, available, columns = COLUMNS) {
  let shown = layout.order.filter((key) => !layout.hidden.includes(key));
  const squeezed = [];
  const floors = () =>
    shown.reduce((sum, key) => sum + floorOf(layout, key, columns), 0);
  while (floors() > available) {
    const victim = HIDE_RANK.find((key) => shown.includes(key));
    if (!victim) break;
    shown = shown.filter((key) => key !== victim);
    squeezed.push(victim);
  }
  const widths = split(layout, shown, available, columns);
  const template = shown.map((key) => `${widths[key].toFixed(4)}rem`).join(" ");
  return { shown, squeezed, widths, template };
}

/**
 * The columns with Number's minimum set to fit `largest`, the highest pair
 * number in the results, in full: monospace digits at the table's text size
 * (0.6875rem, about 0.61em a digit) plus the cell's padding.
 */
export function fitNumber(columns, largest) {
  const digits = String(Math.max(1, largest || 0)).length;
  const min = Math.ceil((digits * 0.6875 * 0.61 + 0.875) * 8) / 8;
  return {
    ...columns,
    number: {
      ...columns.number,
      min,
      share: Math.max(columns.number.share, min),
    },
  };
}

/**
 * The columns with each capped column's `max` (rem) from `caps`, never below
 * its comfortable minimum.
 */
export function withCaps(columns, caps) {
  const out = { ...columns };
  for (const [key, max] of Object.entries(caps)) {
    if (!out[key]) continue;
    out[key] = { ...out[key], max: Math.max(max, out[key].min) };
  }
  return out;
}

/** Cell padding and border, in px, beside a capped column's widest text. */
const CELL_PADDING_PX = 14;
/** Three 14px badge slots, their gaps, padding and border, in px. */
const BADGES_PX = 3 * 14 + 4 + 6 + 1;
/** The matched_in lanes before the badges: seven 5px lanes, their 2px gaps and 6px padding, in px. */
export const LANES_PX = 7 * 5 + 6 * 2 + 6;

/**
 * `columns` with the badges column widened by the matched_in lanes while
 * `lanes` is true (the results carry matched_in), so the lanes take their
 * own room rather than the badges'.
 */
export function withLanes(columns, lanes, remPx) {
  if (!lanes || !columns.badges) return columns;
  const extra = LANES_PX / remPx;
  return { ...columns, badges: { ...columns.badges, min: columns.badges.min + extra, share: columns.badges.share + extra } };
}

/**
 * Each capped column's cap in rem: its widest value (`sample`, or as many
 * 8s as the highest pair number has digits) in the cells' font, or its
 * header label with a sort arrow in the header's font, whichever is wider,
 * plus the cell's padding. `textWidth(text, "cell" | "header")` measures in
 * px in the page's real fonts; `remPx` is the root font size. With `lanes`,
 * the badges column also holds the matched_in lanes.
 */
export function capsFor(columns, { largest, remPx, textWidth, lanes = false }) {
  const caps = {};
  for (const [key, column] of Object.entries(columns)) {
    if (!column.capped) continue;
    if (key === "badges") {
      caps[key] = (BADGES_PX + (lanes ? LANES_PX : 0)) / remPx;
      continue;
    }
    const sample =
      key === "number"
        ? "8".repeat(String(Math.max(1, largest || 0)).length)
        : column.sample;
    const content = textWidth(sample, "cell");
    const label = column.label
      ? textWidth(column.label, "header") + textWidth("↓", "header") + 2
      : 0;
    caps[key] = (Math.max(content, label) + CELL_PADDING_PX) / remPx;
  }
  return caps;
}

/**
 * The widths while the boundary after shown column `i` is dragged `delta`
 * rem from `start` (the fitted widths when the drag began). The side the
 * boundary moves toward gives the width, continuously, so the boundary stays
 * under the pointer:
 *   1. each column, nearest first, shrinks to its comfortable minimum;
 *   2. then the lowest-ranked column there (HIDE_RANK) collapses toward
 *      nothing, then the next; an `exact` column (#) never shows cut off, so
 *      it drops out whole once the drag covers half its width;
 *   3. then, with nothing left to collapse, columns squeeze to FLOOR.
 * The column on the other side (the taker) takes it all, up to its max when
 * it is capped, and the boundary stops there. With `uncappedFirst` (fitting
 * a column to its content), stage 1 takes from the uncapped columns first.
 * Returns { widths, taker }, a collapsed column at 0; `settle` turns it into
 * a layout.
 */
export function trade(
  start,
  shown,
  i,
  delta,
  columns = COLUMNS,
  { uncappedFirst = false } = {},
) {
  const widths = { ...start };
  let givers = delta > 0 ? shown.slice(i + 1) : shown.slice(0, i + 1).reverse();
  if (uncappedFirst)
    givers = [
      ...givers.filter((key) => columns[key].max == null),
      ...givers.filter((key) => columns[key].max != null),
    ];
  const taker = delta > 0 ? shown[i] : shown[i + 1];
  let want = Math.min(
    Math.abs(delta),
    Math.max(0, (columns[taker].max ?? Infinity) - start[taker]),
  );
  const take = (key, floor) => {
    const give = Math.min(want, widths[key] - floor);
    if (give > 0) {
      widths[key] -= give;
      want -= give;
    }
  };
  for (const key of givers)
    if (want > 0) take(key, Math.min(columns[key].min, start[key]));
  for (const key of HIDE_RANK) {
    if (want <= 0 || !givers.includes(key) || columns[key].required) continue;
    if (!columns[key].exact) take(key, 0);
    else if (want >= widths[key] / 2) {
      want -= widths[key];
      widths[key] = 0;
    } else break;
  }
  want = Math.max(0, want);
  for (const key of givers)
    if (want > 0 && widths[key] > 0) take(key, dragFloor(key, columns));
  widths[taker] =
    start[taker] +
    givers.reduce((sum, key) => sum + start[key] - widths[key], 0);
  return { widths, taker };
}

/**
 * The layout once a drag ends on `widths`: a column narrower than its drag
 * floor hides, as if the researcher hid it, and its width goes to the taker;
 * every other shown column's share becomes its width, so nothing else moves.
 * Returns { layout, hid }.
 */
export function settle(layout, widths, shown, taker, columns = COLUMNS) {
  const next = { ...widths };
  const hid = [];
  for (const key of shown) {
    if (key === taker || next[key] >= dragFloor(key, columns)) continue;
    next[taker] += next[key];
    delete next[key];
    hid.push(key);
  }
  return {
    layout: {
      ...layout,
      shares: { ...layout.shares, ...next },
      hidden: [...layout.hidden, ...hid],
    },
    hid,
  };
}

/**
 * Fits shown column `i` of `fitted` (from `fit`) to `target` rem, its content:
 * a capped column's max, or the longest value of Host, Path or Type on
 * screen, measured by the table. Growing takes from the uncapped columns
 * first, then a drag's stages; shrinking gives the room to the nearest
 * uncapped column. Returns { layout, hid }, as `settle` does.
 */
export function fitTo(layout, fitted, i, target, columns = COLUMNS) {
  const key = fitted.shown[i];
  const start = { ...fitted.widths };
  const delta = target - start[key];
  if (Math.abs(delta) < 0.05) return { layout, hid: [] };
  if (delta > 0) {
    const { widths, taker } = trade(start, fitted.shown, i, delta, columns, {
      uncappedFirst: true,
    });
    return settle(layout, widths, fitted.shown, taker, columns);
  }
  const widths = { ...start, [key]: Math.max(target, columns[key].min) };
  const others = [
    ...fitted.shown.slice(i + 1),
    ...fitted.shown.slice(0, i).reverse(),
  ];
  const to = others.find((k) => columns[k].max == null) ?? fitted.shown[i + 1];
  if (to == null) return { layout, hid: [] };
  widths[to] += start[key] - widths[key];
  return {
    layout: { ...layout, shares: { ...layout.shares, ...widths } },
    hid: [],
  };
}
