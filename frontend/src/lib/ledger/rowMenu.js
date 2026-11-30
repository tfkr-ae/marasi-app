// The Ledger's row context menu as data: what it offers for the selected
// pairs, and the text its Copy and Query actions produce. Everything
// is computed from the pairs and the lists the app already holds, never
// fetched, so the menu opens at once. Plain functions, so they load under
// node; RowMenu.svelte renders the items and the Ledger page runs their
// actions.
//
// An item is one of:
//   "sep"                              a divider
//   { heading }                        a submenu heading
//   { id, label, icon, action?, sub?, actionId?, kbd?, disabled?, hint?,
//     checked?, badge?, severity?, danger? }
// `action` is { type, ...arguments } for the page to run on the selection.
// An item with both `sub` and `action` opens the submenu on hover or →, and
// runs the action on a click or ↵.
// `actionId` names the keybinding catalog action whose keys the item shows.
// `icon` is a key into RowMenu.svelte's icon map.
// The highlight item has `swatches` instead of `sub`: one action item per
// highlight, then None, each with a `color` (null for None) and `checked`.
import { canOpenRowMessages } from "../messages/open.js";
import { shortType } from "./table.js";
import { effectivePalette } from "./highlights.js";
import { LAUNCHPADS_EACH_MAX } from "./pairs.js";
import { launchingIds, unlessLaunching } from "../launchPending.js";
import { UNTITLED_LAUNCHPAD } from "../launchpad/format.js";
import { browserViewRefusal } from "../browserView.js";
import { documentTargetItem } from "../tools/documentTargets.js";
import { hasQueryTerm } from "../ledgerQueryFields.js";

const unique = (values) => [...new Set(values)];

/** The pair's URL: scheme, host and path. */
export function pairURL(pair) {
  return `${pair.Scheme ?? "https"}://${pair.Host ?? ""}${pair.Path ?? ""}`;
}

// The path without its query string.
const pathOnly = (path) => String(path ?? "").split("?")[0];

// A pair's highlight number, or null.
const highlightOf = (pair) => (pair?.Highlight >= 1 ? pair.Highlight : null);

// true when every pair has `number` (null: no highlight), "mixed" when some do.
function shareOf(pairs, number) {
  const count = pairs.filter((pair) => highlightOf(pair) === number).length;
  return count === 0 ? false : count === pairs.length ? true : "mixed";
}

// The context menu's highlight swatches: the palette's 8, then None.
function highlightSwatches(pairs, palette) {
  return [
    ...palette.map((h) => ({
      id: `h-${h.number}`,
      label: h.label,
      color: h.color,
      checked: shareOf(pairs, h.number),
      action: { type: "highlight", number: h.number },
    })),
    {
      id: "h-none",
      label: "None",
      color: null,
      checked: shareOf(pairs, null),
      action: { type: "highlight", number: null },
    },
  ];
}

const hasResponse = (pair) => Number(pair?.StatusCode) > 0;
const hasNote = (pair) => pair?.Metadata?.has_note == 1 || Boolean(pair?.Note);

const quote = (value) => JSON.stringify(String(value));

/**
 * Adds `term` to the query. A query with OR is grouped first, so the term
 * narrows all of it.
 */
export function narrowQuery(text, term) {
  const query = String(text ?? "").trim();
  if (!query) return term;
  const grouped = /\bOR\b/.test(query) ? `(${query})` : query;
  return `${grouped} AND ${term}`;
}

// The Query submenu: query terms built from the pairs' own values.

// The operators of a field whose values have an order.
const ORDERED = ["=", "!=", "<", ">"];

// A whole number from a row's number or numeric string, or null.
const wholeNumber = (value) => (/^\d+$/.test(String(value ?? "")) ? Number(value) : null);

// The folder a path sits in, as a wildcard (/v1/users/7 → /v1/users/*), or
// null when that is every path.
function pathFolder(path) {
  const clean = pathOnly(path);
  const folder = `${clean.slice(0, clean.lastIndexOf("/") + 1)}*`;
  return folder.length > 2 ? folder : null;
}

// A stored path's escaping Marasi keeps as it is: unreserved characters,
// the sub-delimiters, : @ [ ] and valid %XX escapes.
const KEPT_ESCAPING = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@[\]/]|%[0-9A-Fa-f]{2})*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The placeholder a path segment collapses to in the sitemap, or the segment.
function sitemapSegment(segment) {
  let value = segment;
  try {
    value = decodeURIComponent(segment);
  } catch {
    // Not UTF-8: no placeholder matches it anyway.
  }
  if (UUID.test(value)) return "{uuid}";
  if (/^\d+$/.test(value)) return "{int}";
  if (/^[0-9a-f]+$/i.test(value) && [32, 40, 64].includes(value.length)) return "{hash}";
  return segment;
}

// The name of the sitemap node a pair's path sits in (its leaf's parent),
// built as Marasi's domain.SitemapPath names nodes: the lowercased origin,
// then the path's escaped segments without its query, empty segments
// dropped and ids collapsed to {int}, {uuid} or {hash}. Null for a path
// whose escaping Marasi would change, rather than guess its name.
function sitemapFolder(pair) {
  if (!pair.Scheme || !pair.Host) return null;
  const path = pathOnly(pair.Path).replace(/\{/g, "%7B").replace(/\}/g, "%7D");
  if (!KEPT_ESCAPING.test(path)) return null;
  const segments = path.split("/").filter(Boolean).map(sitemapSegment);
  return [`${pair.Scheme}://${pair.Host}`.toLowerCase(), ...segments.slice(0, -1)].join("/");
}

// Each field names the query field, how to read a pair's value (null or
// undefined when it has none), whether the value is a "string" (quoted),
// a "number" (bare) or a "time" (quoted), and its operators. `=` and `!=`
// are each other's opposite. `also` lists more values under the same
// field, each with its own operators, offered when every pair shares it.
// A `presence` field also offers `name:*` and `NOT name:*`, each the
// other's opposite; one without `value` offers only those.
const QUERY_MENU_FIELDS = [
  { name: "host", kind: "string", ops: ["=", "!="], value: (pair) => pair.Host || null },
  {
    name: "path",
    kind: "string",
    ops: ["=", "!="],
    value: (pair) => pair.Path || null,
    also: [{ ops: ["=", "!="], value: (pair) => pathFolder(pair.Path) }],
  },
  { name: "method", kind: "string", ops: ["=", "!="], value: (pair) => pair.Method || null },
  { name: "status_code", kind: "number", ops: ORDERED, value: (pair) => wholeNumber(pair.StatusCode) || null },
  { name: "content_type", kind: "string", ops: ["=", "!="], value: (pair) => pair.ContentType || null },
  { name: "number", kind: "number", ops: ORDERED, value: (pair) => wholeNumber(pair.Number) },
  { name: "length", kind: "number", ops: ORDERED, value: (pair) => wholeNumber(pair.Length) },
  { name: "requested_at", kind: "time", ops: ["<", ">"], value: (pair) => pair.RequestedAt || null },
  { name: "responded_at", kind: "time", ops: ["<", ">"], value: (pair) => pair.RespondedAt || null },
  { name: "client_protocol", kind: "string", ops: ["=", "!="], value: (pair) => pair.ClientProtocol || null },
  { name: "origin_protocol", kind: "string", ops: ["=", "!="], value: (pair) => pair.OriginProtocol || null },
  { name: "scheme", kind: "string", ops: ["=", "!="], value: (pair) => pair.Scheme || null },
  // The route's name; "" for a pair sent directly, none before its response.
  { name: "upstream_proxy", kind: "string", ops: ["=", "!="], value: (pair) => pair.Route?.Name ?? null },
  { name: "sitemap", kind: "string", ops: ["=", "!="], value: sitemapFolder },
  // The presence fields, in the badges column's order. A row carries no
  // finding, test case or launchpad ids, so those offer presence only.
  { name: "highlight", kind: "number", ops: ["=", "!="], presence: true, value: highlightOf },
  { name: "note", presence: true },
  { name: "launchpad", presence: true },
  { name: "streamed", presence: true },
  { name: "request_framing", kind: "string", ops: ["=", "!="], value: (pair) => pair.Streamed?.request?.framing || null },
  { name: "response_framing", kind: "string", ops: ["=", "!="], value: (pair) => pair.Streamed?.response?.framing || null },
  { name: "finding", presence: true },
  { name: "test_case", presence: true },
];

// The fields a right-clicked column (table.js LEDGER_COLUMNS's key) leads with.
const COLUMN_FIELDS = {
  host: ["host"],
  path: ["path", "sitemap"],
  method: ["method"],
  status: ["status_code"],
  type: ["content_type"],
  number: ["number"],
  size: ["length"],
  time: ["requested_at"],
  protocol: ["client_protocol", "origin_protocol"],
  badges: ["highlight", "note", "launchpad", "streamed", "request_framing", "response_framing", "finding"],
};

const OPPOSITE_OP = { "=": "!=", "!=": "=" };

// The longest value a label shows whole; the term keeps it whole.
const LABEL_VALUE_MAX = 48;
// The longest label, for an OR group over many values.
const LABEL_MAX = 120;
// How many values a picked column offers `!=` for.
const QUERY_NOT_MAX = 3;

const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// A field's value as the grammar writes it.
const queryValue = (field, value) => (field.kind === "number" ? String(value) : quote(value));

// A term on one value: { term, label, opposite }.
function valueTerm(field, op, value) {
  const term = (shown) => `${field.name} ${op} ${shown}`;
  const opposite = OPPOSITE_OP[op];
  return {
    term: term(queryValue(field, value)),
    label: term(field.kind === "number" ? String(value) : quote(shorten(String(value), LABEL_VALUE_MAX))),
    opposite: opposite ? `${field.name} ${opposite} ${queryValue(field, value)}` : null,
  };
}

// The field's terms over `pairs`, then its `also` values' when every pair
// shares them, then a `presence` field's `name:*` and `NOT name:*`.
function fieldTerms(field, pairs, picked) {
  return [
    ...(field.value ? readerTerms(field, field, pairs, picked) : []),
    ...(field.also ?? []).flatMap((reader) => readerTerms(field, reader, pairs, false)),
    ...(field.presence ? presenceTerms(field) : []),
  ];
}

// `name:*` and `NOT name:*`: they need no value, so any pairs get them.
function presenceTerms({ name }) {
  return [
    { term: `${name}:*`, label: `${name}:*`, opposite: `NOT ${name}:*` },
    { term: `NOT ${name}:*`, label: `NOT ${name}:*`, opposite: `${name}:*` },
  ];
}

// The terms of one reader ({ ops, value }) over `pairs`. A `picked` field
// (the clicked column's) with several values gives an OR group of them and
// `!=` for the first few; any other field only offers a value every pair
// shares.
function readerTerms(field, { ops, value: read }, pairs, picked) {
  const all = pairs.map(read);
  const values = unique(all.filter((value) => value != null));
  const shared = values.length === 1 && all.every((value) => value != null);
  if (!shared && !(picked && values.length)) return [];
  if (values.length === 1) return ops.map((op) => valueTerm(field, op, values[0]));
  if (field.kind === "time") {
    // Times have no = to OR together: before the earliest, after the latest.
    const sorted = [...values].sort((a, b) => Date.parse(a) - Date.parse(b));
    return [valueTerm(field, "<", sorted[0]), valueTerm(field, ">", sorted.at(-1))];
  }
  const each = values.map((value) => valueTerm(field, "=", value));
  return [
    {
      term: `(${each.map((t) => t.term).join(" OR ")})`,
      label: shorten(`(${each.map((t) => t.label).join(" OR ")})`, LABEL_MAX),
      opposite: null,
    },
    ...values.slice(0, QUERY_NOT_MAX).map((value) => valueTerm(field, "!=", value)),
  ];
}

const termItem = (field, { term, label }, index) => ({
  id: `q-${field.name}-${index}`,
  label,
  action: { type: "narrow", term },
});

// The metadata submenu: `=`, `!=` and `:*` for the pairs' top-level
// single-value keys (string, number, boolean or null), up to
// METADATA_KEYS_MAX of them, leaving out the app's own bookkeeping keys and
// nested objects.
const METADATA_KEYS_MAX = 10;
const METADATA_APP_KEYS = new Set(["has_note", "launchpad", "intercepted", "armory_run_id"]);

// A key as the grammar names it: bare when it is a plain name, else quoted.
// The grammar takes no key holding a quote or backslash: null.
function metadataField(key) {
  if (/["\\]/.test(key)) return null;
  return `metadata.${/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : quote(key)}`;
}

// A metadata value as the grammar writes it: strings quoted, numbers,
// booleans and null bare; undefined for one the grammar can't compare.
// `max` shortens a string for a label.
function metadataValue(value, max = Infinity) {
  if (typeof value === "string") return quote(shorten(value, max));
  if (value === null || typeof value === "boolean") return String(value);
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

// Each qualifying key's terms ({ term, label, opposite }), from a value every
// pair shares, in the first pair's key order.
function metadataTerms(pairs) {
  const groups = [];
  for (const [key, value] of Object.entries(pairs[0]?.Metadata ?? {})) {
    if (groups.length === METADATA_KEYS_MAX) break;
    const field = metadataField(key);
    const written = metadataValue(value);
    if (METADATA_APP_KEYS.has(key) || field == null || written === undefined) continue;
    const shared = pairs.every(
      (pair) => Object.hasOwn(pair.Metadata ?? {}, key) && metadataValue(pair.Metadata[key]) === written,
    );
    if (!shared) continue;
    const label = metadataValue(value, LABEL_VALUE_MAX);
    groups.push([
      { term: `${field} = ${written}`, label: `${field} = ${label}`, opposite: `${field} != ${written}` },
      { term: `${field} != ${written}`, label: `${field} != ${label}`, opposite: `${field} = ${written}` },
      { term: `${field}:*`, label: `${field}:*`, opposite: `NOT ${field}:*` },
    ]);
  }
  return groups;
}

// The metadata submenu, a divider between keys, or null when no key has a
// term `applied` doesn't rule out.
function metadataItem(pairs, applied) {
  const groups = metadataTerms(pairs)
    .map((terms) => terms.filter((term) => !applied(term.term) && !applied(term.opposite)))
    .filter((terms) => terms.length);
  if (!groups.length) return null;
  let index = 0;
  return {
    id: "q-metadata",
    label: "metadata",
    sub: groups.flatMap((terms, i) => [
      ...(i ? ["sep"] : []),
      ...terms.map((term) => termItem({ name: "metadata" }, term, index++)),
    ]),
  };
}

/**
 * The Query submenu's items for `pairs`: the right-clicked `column`'s terms
 * flat at the top, then a submenu per other field, in QUERY_MENU_FIELDS's
 * order. Terms `query` already has on their own, and their opposites, are
 * left out, and so is a field with none left.
 */
function queryItems(pairs, { column, query }) {
  const leading = COLUMN_FIELDS[column] ?? [];
  const applied = (text) => text != null && hasQueryTerm(query, text);
  const terms = (field) =>
    fieldTerms(field, pairs, leading.includes(field.name)).filter(
      (term) => !applied(term.term) && !applied(term.opposite),
    );
  const top = QUERY_MENU_FIELDS.filter((field) => leading.includes(field.name)).flatMap((field) =>
    terms(field).map((term, i) => termItem(field, term, i)),
  );
  const subs = QUERY_MENU_FIELDS.filter((field) => !leading.includes(field.name))
    .map((field) => ({ field, terms: terms(field) }))
    .filter(({ terms }) => terms.length)
    .map(({ field, terms }) => ({
      id: `q-${field.name}`,
      label: field.name,
      sub: terms.map((term, i) => termItem(field, term, i)),
    }))
    .concat(metadataItem(pairs, applied) ?? []);
  return [...top, ...(top.length && subs.length ? ["sep"] : []), ...subs];
}

/** The header's summary: count, hosts, methods and status classes with counts. */
export function selectionSummary(pairs) {
  const methods = new Map();
  const classes = new Map();
  for (const pair of pairs) {
    methods.set(pair.Method, (methods.get(pair.Method) ?? 0) + 1);
    const status = Number(pair.StatusCode);
    if (status >= 100) {
      const key = `${Math.floor(status / 100)}xx`;
      classes.set(key, (classes.get(key) ?? 0) + 1);
    }
  }
  return {
    count: pairs.length,
    hosts: unique(pairs.map((pair) => pair.Host)),
    methods: [...methods],
    classes: [...classes].sort(([a], [b]) => (a < b ? -1 : 1)),
  };
}

/**
 * The IDs of `rows` that are like the chosen pairs: "host" (from their
 * hosts), "endpoint" (same method, host and path), "status", "highlight"
 * (highlight `number`, or any of theirs), or "invert" (every row not
 * chosen).
 */
export function similarIDs(kind, rows, chosen, number = null) {
  const hosts = new Set(chosen.map((pair) => pair.Host));
  const endpoints = new Set(chosen.map((pair) => `${pair.Method} ${pair.Host}${pathOnly(pair.Path)}`));
  const statuses = new Set(chosen.map((pair) => Number(pair.StatusCode) || 0));
  const highlights = new Set(number != null ? [number] : chosen.map(highlightOf).filter(Boolean));
  const chosenIDs = new Set(chosen.map((pair) => String(pair.ID)));
  const test = {
    host: (row) => hosts.has(row.Host),
    endpoint: (row) => endpoints.has(`${row.Method} ${row.Host}${pathOnly(row.Path)}`),
    status: (row) => statuses.has(Number(row.StatusCode) || 0),
    highlight: (row) => highlights.has(highlightOf(row)),
    invert: (row) => !chosenIDs.has(String(row.ID)),
  }[kind];
  return test ? rows.filter(test).map((row) => String(row.ID)) : [];
}

/** A Markdown table of the pairs: number, method, URL and status. */
export function markdownTable(pairs, numberOf) {
  return [
    "| # | Method | URL | Status |",
    "|---|---|---|---|",
    ...pairs.map(
      (pair) =>
        `| ${numberOf(pair)} | ${pair.Method} | ${pairURL(pair)} | ${hasResponse(pair) ? pair.StatusCode : "—"} |`,
    ),
  ].join("\n");
}

const shellQuote = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;

/**
 * A cURL command for the pair from its raw request. Host comes from the URL.
 * An HTTP/2 request (Marasi's text form, "GET / HTTP/2") asks curl for
 * HTTP/2 and leaves out its pseudo-header fields, which curl writes itself.
 */
export function curlCommand(pair, raw) {
  const text = String(raw ?? "").replace(/\r\n/g, "\n");
  const split = text.indexOf("\n\n");
  const head = split < 0 ? text : text.slice(0, split);
  const body = split < 0 ? "" : text.slice(split + 2);
  const [requestLine = "", ...fieldLines] = head.split("\n");
  const http2 = / HTTP\/2$/.test(requestLine);
  const headers = fieldLines.filter(
    (line) => line && !line.startsWith(":") && !/^host:/i.test(line) && !/^content-length:/i.test(line),
  );
  return [
    `curl${http2 ? " --http2" : ""} -X ${pair.Method} ${shellQuote(pairURL(pair))}`,
    ...headers.map((line) => `  -H ${shellQuote(line)}`),
    ...(body ? [`  --data-raw ${shellQuote(body)}`] : []),
  ].join(" \\\n");
}

// Link state of a finding or test case over the pairs: true when every pair
// is linked, "mixed" when some are, false when none are; undefined when the
// selection holds pairs the table hasn't loaded, so the state is unknown.
function linkState(target, pairs, partial) {
  if (partial) return undefined;
  const linked = new Set((target.Requests ?? []).map(String));
  const count = pairs.filter((pair) => linked.has(String(pair.ID))).length;
  return count === 0 ? false : count === pairs.length ? true : "mixed";
}

/**
 * A Finding or Test case submenu's `badge` and `sub` over `pairs` and the
 * `targets` (each with the pair IDs it links as Requests). `one` and `n`
 * word the New item (one pair, else "with n requests"); `partial` marks a
 * selection holding pairs not loaded; `newActionId` names the New item's
 * keybinding. Armory's row menu (lib/armory/rowMenu.js) uses it too.
 */
export function linkMenu({
  key,
  noun,
  pairs,
  one = pairs.length === 1,
  n = pairs.length,
  partial = false,
  targets,
  newActionId,
  newType,
  linkType,
  unlinkType,
}) {
  const states = targets.map((target) => [target, linkState(target, pairs, partial)]);
  // With the state unknown, any of them can be unlinked.
  const linked = partial ? states : states.filter(([, state]) => state);
  const title = (target) => target.Title || `Untitled ${noun}`;
  return {
    badge: partial ? null : linked.length || null,
    sub: [
      {
        id: `${key}-new`,
        label: one ? `New ${noun} from this request` : `New ${noun} with ${n} requests`,
        icon: "plus",
        actionId: newActionId,
        disabled: partial,
        hint: NOT_FOR_ALL,
        action: { type: newType },
      },
      {
        id: `${key}-link`,
        label: `Link to ${noun}`,
        icon: "link",
        disabled: !targets.length,
        hint: `No ${noun}s yet`,
        sub: states.map(([target, checked]) => ({
          id: `${key}-${target.ID}`,
          label: title(target),
          severity: target.Severity,
          checked,
          // Linking pairs that are all linked already changes nothing.
          disabled: checked === true,
          hint: "Already linked",
          action: { type: linkType, id: target.ID, title: title(target) },
        })),
      },
      ...(linked.length
        ? [
            {
              id: `${key}-unlink`,
              label: `Unlink from ${noun}`,
              icon: "unlink",
              sub: linked.map(([target]) => ({
                id: `${key}u-${target.ID}`,
                label: title(target),
                action: { type: unlinkType, id: target.ID, title: title(target) },
              })),
            },
          ]
        : []),
    ],
  };
}

/**
 * Send to Launchpad's New item: for one pair, else "with `many` entries".
 * `actionId` names its keybinding, if any.
 */
export function newLaunchpadItem(one, many, actionId) {
  return {
    id: "lp-new",
    label: one ? "New launchpad" : `New launchpad with ${many} entries`,
    icon: "plus",
    actionId,
    action: { type: "new-launchpad" },
  };
}

/** Send to Launchpad's "Add to launchpad" item, listing `launchpads`. */
export function addToLaunchpadItem(launchpads) {
  return {
    id: "lp-add",
    label: "Add to launchpad",
    icon: "link",
    disabled: !launchpads.length,
    hint: "No launchpads yet",
    sub: launchpads.map((launchpad) => ({
      id: `lp-${launchpad.ID}`,
      label: launchpad.Name || UNTITLED_LAUNCHPAD,
      action: { type: "add-to-launchpad", id: launchpad.ID, name: launchpad.Name },
    })),
  };
}

// The hint on actions that need every pair loaded, under a ⌘A selection
// that holds pairs the table hasn't loaded.
const NOT_FOR_ALL = "Not for all matching";

/**
 * True when a ⌘A selection (`all`, with `count` pairs, null until counted)
 * holds pairs beyond `pairs`, the loaded ones.
 */
export function isPartialSelection(pairs, { all = false, count = null } = {}) {
  return all && !(count != null && count <= pairs.length);
}

// How many of `pairs` are still launching, from `launchpadId` when given.
const launchingCount = (pairs, pendingLaunches, launchpadId = null) =>
  launchingIds(pendingLaunches, pairs.map((pair) => pair.ID), launchpadId).length;

/**
 * The menu for `pairs`, the selected pairs the table has loaded, in table
 * order. `context` holds what the app already knows: { launchpads,
 * findings, testCases, drawings and recipes (the tool document
 * collections' { items, openId }), chef (whether the app offers CyberChef),
 * palette (the effective highlight palette), pendingLaunches (the launchpad store's, each { ID, LaunchpadID }
 * with its pair's ID), all, count, streamedRead (the pair whose full read
 * showed streamed metadata, lib/messages/open.js), column (the right-clicked
 * column's key in LEDGER_COLUMNS, null from the keyboard, ⌘K, the drawer, a
 * shortcut or a long press), query (the query box's text) and clicked (the
 * right-clicked pair) }. Query's terms lead with `column`'s fields, leave
 * out what `query` already has, and come from `clicked` under a ⌘A
 * selection that isn't loaded. `all` marks a ⌘A selection, whose
 * `count` pairs (null until counted) can be more than the loaded ones;
 * actions that need each pair are disabled then, and Delete and Remove from
 * launchpad stay enabled for Marasi to refuse what is still launching.
 */
export function menuFor(
  pairs,
  {
    launchpads = [],
    findings = [],
    testCases = [],
    drawings = null,
    recipes = null,
    chef = false,
    palette = effectivePalette(),
    pendingLaunches = [],
    all = false,
    count = null,
    streamedRead = null,
    column = null,
    query = "",
    clicked = null,
  } = {},
) {
  if (pairs.length === 0) return [];
  // Some selected pairs aren't loaded: only bulk actions can reach them.
  const partial = isPartialSelection(pairs, { all, count });
  // The other pairs' values aren't loaded under ⌘A, so Query's terms come
  // from the right-clicked pair.
  const queryMenu = queryItems(partial ? [clicked ?? pairs[0]] : pairs, { column, query });
  const n = partial ? count : pairs.length;
  const launching = (launchpadId) => (partial ? 0 : launchingCount(pairs, pendingLaunches, launchpadId));
  const many = n == null ? "all" : n.toLocaleString();
  const one = n === 1 ? pairs[0] : null;
  const hosts = unique(pairs.map((pair) => pair.Host));
  const types = unique(pairs.map((pair) => pair.ContentType).filter(Boolean));
  const statuses = unique(pairs.map((pair) => Number(pair.StatusCode) || 0));
  const highlights = unique(pairs.map(highlightOf).filter(Boolean)).sort((a, b) => a - b);
  const websocket = one && canOpenRowMessages(one, { streamedRead });
  const finding = linkMenu({
    key: "f",
    noun: "finding",
    pairs,
    one,
    n: many,
    partial,
    targets: findings,
    newActionId: "ledger.drawer-open.create-finding",
    newType: "new-finding",
    linkType: "link-finding",
    unlinkType: "unlink-finding",
  });
  const testCase = linkMenu({
    key: "t",
    noun: "test case",
    pairs,
    one,
    n: many,
    partial,
    targets: testCases,
    newActionId: "ledger.drawer-open.create-test-case",
    newType: "new-test-case",
    linkType: "link-test-case",
    unlinkType: "unlink-test-case",
  });

  // No "Open in drawer": a right-click focuses its row, so the drawer
  // already shows it.
  return [
    ...(websocket
      ? [
          {
            id: "websocket",
            label: "Open messages",
            icon: "radio",
            actionId: "ledger.drawer-open.websocket.open-stream",
            action: { type: "websocket", id: one.ID },
          },
        ]
      : []),
    ...(websocket ? ["sep"] : []),
    {
      id: "launchpad",
      label: "Send to Launchpad",
      icon: "send",
      // Clicking it sends to a new launchpad, as its New item does.
      action: { type: "new-launchpad" },
      sub: [
        newLaunchpadItem(one, many, "ledger.drawer-open.send-to-launchpad"),
        ...(!one
          ? [
              {
                id: "lp-each",
                label: `${many} launchpads, one each`,
                disabled: partial || n > LAUNCHPADS_EACH_MAX,
                hint: `Up to ${LAUNCHPADS_EACH_MAX} at a time`,
                action: { type: "launchpad-each" },
              },
            ]
          : []),
        addToLaunchpadItem(launchpads),
        // The pairs' launchpads aren't loaded with them, so every launchpad
        // is offered; Marasi reports how many were in it.
        ...(launchpads.length
          ? [
              {
                id: "lp-remove",
                label: "Remove from launchpad",
                icon: "unlink",
                sub: launchpads.map((launchpad) => ({
                  id: `lpu-${launchpad.ID}`,
                  label: launchpad.Name || UNTITLED_LAUNCHPAD,
                  ...unlessLaunching(launching(launchpad.ID)),
                  action: { type: "remove-from-launchpad", id: launchpad.ID, name: launchpad.Name },
                })),
              },
            ]
          : []),
      ],
    },
    {
      id: "armory",
      label: one ? "Send to Armory" : `Send ${many} to Armory`,
      icon: "swords",
      actionId: "ledger.drawer-open.send-to-armory",
      disabled: partial,
      hint: NOT_FOR_ALL,
      action: { type: "armory" },
    },
    documentTargetItem({
      id: "drawing",
      label: "Add to Drawing",
      icon: "shapes",
      noun: "drawing",
      documents: drawings,
      actionId: "global.add-to-drawing",
      off: one ? null : "One request at a time",
      action: { type: "add-to-drawing", id: pairs[0].ID },
    }),
    ...(chef
      ? [
          documentTargetItem({
            id: "chef",
            label: "Send to CyberChef",
            icon: "cooking-pot",
            noun: "recipe",
            documents: recipes,
            off: one ? null : "One request at a time",
            action: { type: "send-to-chef", id: pairs[0].ID },
          }),
        ]
      : []),
    {
      id: "browser-view",
      label: "Copy browser view URL",
      icon: "globe",
      actionId: "ledger.drawer-open.copy-browser-view-url",
      disabled: !one || Boolean(browserViewRefusal(one)),
      hint: one ? browserViewRefusal(one) : "One request at a time",
      action: { type: "browser-view", id: pairs[0].ID },
    },
    "sep",
    { id: "finding", label: "Finding", icon: "finding", ...finding },
    { id: "testcase", label: "Test case", icon: "testcase", ...testCase },
    ...(one
      ? [
          {
            id: "note",
            label: one.Metadata?.has_note == 1 || one.Note ? "Edit note…" : "Add note…",
            icon: "pen",
            actionId: "ledger.drawer-open.view-note",
            action: { type: "note", id: one.ID },
          },
        ]
      : [
          {
            id: "note",
            label: "Note",
            icon: "pen",
            sub: [
              {
                id: "n-append",
                label: "Append a note…",
                icon: "plus",
                action: { type: "append-note" },
              },
              {
                id: "n-clear",
                label: "Clear notes…",
                icon: "eraser",
                danger: true,
                disabled: !partial && !pairs.some(hasNote),
                hint: "No notes to clear",
                action: { type: "clear-notes" },
              },
            ],
          },
        ]),
    {
      id: "highlight",
      label: "Highlight",
      icon: "highlighter",
      // Under a partly loaded ⌘A selection, the pairs' own highlights are
      // unknown. Otherwise a swatch every pair already has (None, when none
      // has one) would change nothing, so it is disabled.
      swatches: highlightSwatches(pairs, palette).map((swatch) =>
        partial
          ? { ...swatch, checked: undefined, disabled: false }
          : {
              ...swatch,
              disabled: swatch.checked === true,
              hint: swatch.color ? "Already highlighted" : "Nothing to clear",
            },
      ),
    },
    "sep",
    {
      id: "copy",
      label: "Copy",
      icon: "copy",
      disabled: partial,
      hint: NOT_FOR_ALL,
      sub: [
        {
          id: "c-url",
          label: one ? "URL" : `${many} URLs`,
          actionId: "ledger.drawer-open.copy-url",
          action: { type: "copy", what: "urls" },
        },
        {
          id: "c-curl",
          label: one ? "As a cURL command" : `${many} requests as cURL commands`,
          action: { type: "copy", what: "curl" },
        },
        {
          id: "c-req",
          label: one ? "Raw request" : `${many} raw requests`,
          actionId: "ledger.drawer-open.copy-raw-request",
          action: { type: "copy", what: "requests" },
        },
        {
          id: "c-res",
          label: one ? "Raw response" : `${many} raw responses`,
          actionId: "ledger.drawer-open.copy-raw-response",
          disabled: !pairs.some(hasResponse),
          hint: "No response yet",
          action: { type: "copy", what: "responses" },
        },
        {
          id: "c-md",
          label: one ? "As a Markdown table" : `${many} requests as a Markdown table`,
          action: { type: "copy", what: "markdown" },
        },
        {
          id: "c-numbers",
          label: one ? "Request number" : `${many} request numbers`,
          action: { type: "copy", what: "numbers" },
        },
      ],
    },
    {
      id: "query",
      label: "Query",
      icon: "filter",
      disabled: !queryMenu.length,
      hint: "Nothing to add to the query",
      sub: queryMenu,
    },
    ...(types.length
      ? [
          {
            id: "hide-type",
            label: "Hide type",
            icon: "eye-off",
            sub: types.slice(0, 3).map((type) => ({
              id: `x-${type}`,
              label: `${shortType(type)} (${type})`,
              action: { type: "hide-type", contentType: type },
            })),
          },
        ]
      : []),
    {
      id: "select",
      label: "Select",
      icon: "select",
      sub: [
        {
          id: "s-host",
          label: hosts.length === 1 ? `All from ${hosts[0]}` : `All from these ${hosts.length} hosts`,
          action: { type: "select", kind: "host" },
        },
        {
          id: "s-endpoint",
          label: "Same endpoint (method + path)",
          action: { type: "select", kind: "endpoint" },
        },
        {
          id: "s-status",
          label:
            statuses.length === 1 ? `All with status ${statuses[0] || "pending"}` : "Same statuses",
          action: { type: "select", kind: "status" },
        },
        ...highlights.map((number) => ({
          id: `s-highlight-${number}`,
          label:
            highlights.length === 1
              ? "All with this highlight"
              : `All with highlight ${palette[number - 1]?.label ?? number}`,
          action: { type: "select", kind: "highlight", number },
        })),
        { id: "s-invert", label: "Invert selection", action: { type: "select", kind: "invert" } },
      ],
    },
    "sep",
    {
      id: "metadata",
      label: "Metadata…",
      icon: "braces",
      actionId: "ledger.drawer-open.view-metadata",
      disabled: !one,
      hint: "One request at a time",
      action: { type: "metadata", id: pairs[0].ID },
    },
    {
      id: "delete",
      label: one ? "Delete from project…" : `Delete ${many} from project…`,
      icon: "trash",
      danger: true,
      ...unlessLaunching(launching()),
      action: { type: "delete" },
    },
  ];
}

const isAction = (item) => item && item !== "sep" && !item.heading;

// Calls `visit(item, trail)` for every leaf action, with its submenu path
// as `trail`. A leaf under a disabled submenu comes disabled, with the
// submenu's hint.
function eachLeaf(items, visit, trail = [], parent = null) {
  for (const item of items) {
    if (!isAction(item)) continue;
    const children = item.sub ?? item.swatches;
    const blocked = parent ?? (item.disabled ? item : null);
    if (children) eachLeaf(children, visit, [...trail, item.label], blocked);
    else visit(parent ? { ...item, disabled: true, hint: parent.hint } : item, trail);
  }
}

/**
 * Every action whose label or submenu path contains `text`, ignoring case,
 * flattened with its path as `trail`. Blank text returns the menu as is.
 */
export function filterMenu(items, text) {
  const needle = String(text ?? "").trim().toLowerCase();
  if (!needle) return items;
  const out = [];
  eachLeaf(items, (item, trail) => {
    if ([...trail, item.label].join(" ").toLowerCase().includes(needle)) out.push({ ...item, trail });
  });
  return out;
}

/**
 * The menu action a keyboard shortcut runs: the item whose `actionId` is
 * `actionId`, as { action, disabled, hint }, so the shortcut acts exactly
 * as choosing it would, and says why when the menu disables it. null when
 * the menu has no such item.
 */
export function menuAction(items, actionId) {
  let found = null;
  eachLeaf(items, (item) => {
    if (!found && item.actionId === actionId) {
      found = { action: item.action, disabled: Boolean(item.disabled), hint: item.disabled ? item.hint : undefined };
    }
  });
  return found;
}

/** Leaves of `items` that can run: not separators, headings or disabled. */
export function isRunnable(item) {
  return isAction(item) && !item.disabled;
}

/** True for the row of highlight swatches. */
export function isSwatchRow(item) {
  return isAction(item) && Array.isArray(item.swatches);
}
