// The Ledger table's columns, and how a pair's cells, badges and highlight
// are shown. Plain functions over the store's rows, so they load under node.
import { upgradeFromLedgerRow, upgradePresentation } from "../websocket/presentation.js";
import { sameID } from "./pairs.js";
import { COLUMNS, DEFAULT_ORDER } from "./columnLayout.js";

/**
 * The header row's height in px for rows `rowHeight` px tall (ledgerRowHeight
 * in lib/textSize.js gives that for the Text size). On a phone (`touch`) it
 * is at least 34px, so a finger can find its borders.
 */
export function headerHeight(rowHeight, { touch = false } = {}) {
  return touch ? Math.max(rowHeight + 2, 34) : rowHeight + 2;
}

/**
 * The table's columns, in their default order, each column layout entry
 * (columnLayout.js COLUMNS: label, name, align, `sort`, the Marasi order_by
 * field a click on the header sorts by) with its `key`.
 */
export const LEDGER_COLUMNS = Object.freeze(DEFAULT_ORDER.map((key) => Object.freeze({ key, ...COLUMNS[key] })));

// Newest first by Marasi's pair number (marasi docs/adr/2026-10-16-pairs-are-numbered-in-capture-order.md): unlike
// requested_at, it reads strictly in order under concurrent capture.
export const DEFAULT_SORT = Object.freeze({ field: "number", desc: true });

const isDefaultSort = (sort) => sort?.field === DEFAULT_SORT.field && sort?.desc === DEFAULT_SORT.desc;

/** The column's aria-sort: "ascending" or "descending" when the table is sorted by it, else "none". */
export function sortAria(sort, column) {
  if (!column.sort || sort?.field !== column.sort) return "none";
  return sort.desc ? "descending" : "ascending";
}

/**
 * "↑" or "↓" when the table is sorted by the column's field, else "". The
 * default sort shows none, so an arrow always means a sort the researcher
 * chose.
 */
export function sortMark(sort, column) {
  if (isDefaultSort(sort)) return "";
  const aria = sortAria(sort, column);
  return aria === "none" ? "" : aria === "descending" ? "↓" : "↑";
}

/** The header's tooltip. */
export function sortTitle(sort, column) {
  if (isDefaultSort(sort) && column.sort === DEFAULT_SORT.field) return "Newest first · click for oldest first";
  return `Sort by ${column.name.toLowerCase()}`;
}

/**
 * The scroll position, measured from the first row, that keeps the row
 * `anchorID` where it was (`offset` px scrolled into it) after the rows
 * changed around it, or null when it is gone.
 */
export function keepRowInPlace({ anchorID, offset, rows, rowHeight, indexMap = null }) {
  if (anchorID == null) return null;
  const index = indexMap ? (indexMap.get(String(anchorID)) ?? -1) : rows.findIndex((row) => sameID(row.ID, anchorID));
  return index < 0 ? null : index * rowHeight + offset;
}

/**
 * True when row `index` sits right under the sticky header, so its focus
 * frame needs no top edge: the header's own border is there. `scrollTop`
 * is measured from the first row.
 */
export function meetsHeader(index, scrollTop, rowHeight) {
  return index * rowHeight === Math.round(scrollTop);
}

/**
 * The status bar's position readout: which rows of the results are in view,
 * "rows 40,011–40,047". `start` is the loaded window's offset in the results
 * (null when unknown) and `first`/`last` the window rows in view. "" when
 * unknown or empty.
 */
export function positionLabel({ start, first, last, empty = false }) {
  if (start == null || empty) return "";
  return `rows ${(start + first + 1).toLocaleString()}–${(start + last + 1).toLocaleString()}`;
}

/**
 * True when row `index`'s bottom edge sits on the viewport's bottom (`height`
 * px of rows below the header), so its focus frame needs no bottom edge:
 * the drawer's border or the status bar is there.
 */
export function meetsFooter(index, scrollTop, rowHeight, height) {
  return (index + 1) * rowHeight === Math.round(scrollTop) + Math.round(height);
}

/**
 * The scroll position, measured from the first row, that a jump to row
 * `index` uses: unchanged when the row is fully in view, else the one that
 * puts the row in the middle (never above the first row).
 */
export function scrollToCenter({ scrollTop, height, rowHeight }, index) {
  const top = index * rowHeight;
  if (top >= scrollTop && top + rowHeight <= scrollTop + height) return scrollTop;
  return Math.max(0, top - (height - rowHeight) / 2);
}

/**
 * The rows a windowed list renders: those in view and `overscan` more on
 * either side. `scrollTop` is measured from the first row. `end` is exclusive.
 */
export function visibleRange({ scrollTop, height, count, rowHeight, overscan }) {
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(count, Math.ceil((scrollTop + height) / rowHeight) + overscan);
  return { start, end: Math.max(start, end) };
}

/**
 * The top row in view at `scrollTop`, measured from the first row: its
 * index, and how many px the view is scrolled into it.
 */
export function topRow(scrollTop, rowHeight) {
  const index = Math.floor(scrollTop / rowHeight);
  return { index, offset: scrollTop - index * rowHeight };
}

/** How many rows start in a view `height` px tall: at least one. */
export function rowsPerView(height, rowHeight) {
  return Math.max(1, Math.ceil(height / rowHeight));
}

/** How far a page down or up scrolls: a view's height less one row, but at least a row. */
export function pageDistance(height, rowHeight) {
  return Math.max(height - rowHeight, rowHeight);
}

/**
 * The scroll position, measured from the first row, that shows row `index`
 * while moving as little as possible.
 */
export function scrollToReveal({ scrollTop, height, rowHeight }, index) {
  const top = index * rowHeight;
  if (top < scrollTop) return top;
  if (top + rowHeight > scrollTop + height) return top + rowHeight - height;
  return scrollTop;
}

const SHORT_TYPES = {
  "application/javascript": "js",
  "text/javascript": "js",
  "text/plain": "text",
  "text/event-stream": "sse",
  "image/jpeg": "jpg",
  "image/x-icon": "ico",
  "application/octet-stream": "binary",
  "application/x-www-form-urlencoded": "form",
};

const shortTypeCache = new Map();
const SHORT_TYPE_CACHE_MAX = 512;

/** A short name for a content type: "json" for "application/json; charset=utf-8". */
export function shortType(contentType) {
  if (!contentType) return "";
  const cached = shortTypeCache.get(contentType);
  if (cached !== undefined) return cached;
  const semi = contentType.indexOf(";");
  const type = (semi >= 0 ? contentType.slice(0, semi) : contentType).trim().toLowerCase();
  const result = !type ? "" : (SHORT_TYPES[type] ?? type.split("/")[1] ?? type);
  if (shortTypeCache.size >= SHORT_TYPE_CACHE_MAX) shortTypeCache.clear();
  shortTypeCache.set(contentType, result);
  return result;
}

/**
 * The Status column's text: the code, or "…" while a pair has no response.
 * Marasi stores -1 for that (status_code's default); a live pair has 0.
 */
export function statusText(code) {
  const n = Number(code);
  return n > 0 ? String(n) : "…";
}

// Marasi's protocol names (marasi domain.ProtocolHTTP1, ProtocolHTTP2) as
// the table shows them.
const PROTOCOL_TEXT = { "http/1.1": "1.1", h2: "h2" };
const protocolShort = (protocol) => PROTOCOL_TEXT[protocol] ?? protocol ?? "";

/**
 * A pair's protocol for the Proto column: "h2" or "1.1" when both legs
 * used it, "h2→1.1" when Marasi translated between the client's and the
 * origin's. Blank for a pair from a Marasi that records none.
 */
export function protocolText(row) {
  const client = protocolShort(row?.ClientProtocol);
  const origin = protocolShort(row?.OriginProtocol);
  if (!client) return "";
  return !origin || origin === client ? client : `${client}→${origin}`;
}

/** The Proto cell's tooltip: each leg's protocol in full, "" when unknown. */
export function protocolTitle(row) {
  const client = row?.ClientProtocol;
  const origin = row?.OriginProtocol;
  if (!client) return "";
  return !origin || origin === client ? client : `client ${client} · origin ${origin}`;
}

/** A response length for the Size column: "512 B", "2.0 KB", "3.0 MB"; blank for none. */
export function formatSize(length) {
  const n = Number(length);
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// The order a streamed pair's endings rank in when its directions differ:
// a cancel or reset tells more than a direction that completed.
const ENDING_RANK = ["complete", "cut short", "reset", "cancelled"];

/**
 * A streamed pair's badge (GLOSSARY Streamed pair) from its row's
 * `Streamed`, or null for an ordinary pair and a row from a Marasi without
 * streamed state. The label names each streamed direction's framing and
 * whether the pair is live, ended, cancelled, reset or cut short; live is
 * coloured, ended plain, and any other ending slashed.
 */
export function streamedBadge(streamed) {
  const directions = [
    ["request", streamed?.request],
    ["response", streamed?.response],
  ].filter(([, d]) => d);
  if (!directions.length) return null;
  const framings = directions.map(([name, d]) => `${name} ${d.framing}`).join(", ");
  const endings = directions.map(([, d]) => d.ending ?? null);
  if (endings.includes(null)) {
    return { key: "streamed", label: `Streamed: ${framings} · live`, tone: "text-success-500" };
  }
  const ending = endings.reduce((a, b) => (ENDING_RANK.indexOf(b) > ENDING_RANK.indexOf(a) ? b : a));
  if (ending === "complete") return { key: "streamed", label: `Streamed: ${framings} · ended` };
  return { key: "streamed", label: `Streamed: ${framings} · ${ending}`, tone: "text-error-500", slashed: true };
}

/**
 * The tooltip for a pair whose bodies search reads only in part (its
 * IndexCut, from trafficApi's toIndexCut), or "" when neither is cut.
 * `side` ("request" or "response") asks about one body only.
 */
export function indexCutLabel(cut, side = null) {
  const request = Boolean(cut?.Request) && side !== "response";
  const response = Boolean(cut?.Response) && side !== "request";
  if (!request && !response) return "";
  if (side) return "Search covers only the first 256 KB of this body";
  const which = request && response ? "request and response bodies" : request ? "request body" : "response body";
  return `Search covers only the first 256 KB of the ${which}`;
}

/**
 * The badges a row shows, in slot order: { key, label, tone?, slashed? }.
 * `label` is the badge's tooltip and its line in the "+N" list; `tone` is a
 * text colour class. With `bodySearch` (the results come from a query that
 * reads body text), a pair whose body search read only in part leads with
 * `search-cut`, so a miss there isn't taken as proof. Where a query result
 * matched (its MatchedIn) is drawn by MatchedLanes.svelte, not a badge.
 */
export function rowBadges(row, { bodySearch = false } = {}) {
  const meta = row?.Metadata ?? {};
  const upgrade = upgradePresentation(upgradeFromLedgerRow(row));
  const badges = [];
  const cut = bodySearch ? indexCutLabel(row?.IndexCut) : "";
  if (cut) badges.push({ key: "search-cut", label: cut });
  if (upgrade.isUpgrade) {
    badges.push({
      key: "websocket",
      label: upgrade.tooltip || "WebSocket upgrade",
      tone: upgrade.iconClass,
      slashed: Boolean(upgrade.slashed),
    });
  }
  const streamed = streamedBadge(row?.Streamed);
  if (streamed) badges.push(streamed);
  if (meta.launchpad) badges.push({ key: "launchpad", label: "In a launchpad" });
  if (meta.armory_run_id) badges.push({ key: "armory", label: "From Armory" });
  if (meta.intercepted) {
    badges.push({ key: "intercepted", label: "Intercepted" });
    if (meta["original-request"] !== undefined) {
      badges.push({ key: "edited-request", label: "Request edited in flight" });
    }
    if (meta["original-response"] !== undefined) {
      badges.push({ key: "edited-response", label: "Response edited in flight" });
    }
  }
  if (meta.has_note == 1 || row?.Note) badges.push({ key: "note", label: "Has a note" });
  if (meta.override_host) {
    badges.push({ key: "override-host", label: `Host overridden: ${meta.override_host}` });
  }
  return badges;
}

/**
 * Splits a row's badges over its three slots: all of them when they fit,
 * otherwise the first two and a "+N" count of the rest.
 */
export function badgeSlots(badges, slots = 3) {
  if (badges.length <= slots) return { visible: badges, more: 0 };
  const visible = badges.slice(0, slots - 1);
  return { visible, more: badges.length - visible.length };
}

/**
 * The colour of a row's highlight (1-8) from the palette, or null. Old hex
 * highlights in metadata are not drawn: opening the project migrates them
 * to numbers.
 */
export function rowHighlight(row, palette) {
  const number = row?.Highlight;
  if (number >= 1 && number <= palette.length) return palette[number - 1].color;
  return null;
}
