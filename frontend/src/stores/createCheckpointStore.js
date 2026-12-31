// The Checkpoint store: the held Checkpoint items in hold order, the
// selected one, and the researcher's edits, kept per item in memory until
// the item leaves. Every backend call goes through the injected `api` (see
// checkpointApi.js for the service's), so this module loads under
// node --test.
import { get, writable } from "svelte/store";
import { heldProtocol } from "../lib/checkpoint/httpParse.js";
import { isCheckpointGone } from "../lib/checkpointHeld.js";
import { editableText } from "../lib/messages/streamMessage.js";
import { editableWsPayload } from "../lib/websocket/payload.js";
import { sameLines } from "../lib/sameLines.js";
import { decodeBase64Bytes, decodeUtf8 } from "../lib/service/bytes.js";
import { toCheckpointItem } from "./checkpointApi.js";

function initialState() {
  // items: Checkpoint items as the api's getItems returns them, each with
  // `text`, its held raw request or response, its WebSocket payload, its
  // stream message's text (see editableText) or its trailer block's lines,
  // and an HTTP item's `protocol`, "http/1.1" or "h2", read from its held
  // text. editsById: the edited text by item id; parseErrorsById: why an
  // edited HTTP item's text doesn't parse, by item id; refusalsById: why
  // Marasi refused the item's last forward or drop, by item id, until it is
  // edited again. picked: ids picked with ⌘-click or shift-click; anchor:
  // where a shift-click range starts.
  // streamIntercept: Checkpoint's Stream intercept flag.
  return {
    items: [],
    selectedId: null,
    picked: [],
    anchor: null,
    editsById: {},
    parseErrorsById: {},
    refusalsById: {},
    streamIntercept: false,
  };
}

/** Why the item's edit doesn't parse, or "" when it does or isn't edited. */
export function parseErrorOf(state, id) {
  return isDirty(state, id) ? (state.parseErrorsById[id] ?? "") : "";
}

/**
 * Why Marasi refused the item's last forward or drop, as { message, line,
 * column } (line and column 0 when the reason names none), or null.
 */
export function refusalOf(state, id) {
  return state.refusalsById[id] ?? null;
}

const REFUSED = "invalid_checkpoint_request";

// A refusal's reason without the item id Marasi starts it with, and the
// line and column a text form error names.
function refusal(id, err) {
  const raw = err?.body?.message ?? err?.message ?? "";
  const message = raw.startsWith(`${id}: `) ? raw.slice(id.length + 2) : raw;
  const at = /\bline (\d+) column (\d+)\b/.exec(message);
  return { message, line: at ? Number(at[1]) : 0, column: at ? Number(at[2]) : 0 };
}

/**
 * The streamed pair's held stream messages and trailer blocks, oldest
 * first: what the Messages modal's Checkpoint tab lists.
 */
export function heldOfPair(state, pairId) {
  return state.items.filter((item) => (item.Type === "stream" || item.Type === "trailer") && item.PairID === pairId);
}

// The selection after a click on `id`. A plain click selects only it. With
// `toggle` (⌘-click) it joins or leaves the picks, which start from the
// selected item. With `range` (shift-click) the picks become the items from
// the anchor to it in `order`. The clicked item is always the selected one.
function picking(state, id, { toggle = false, range = false, order }) {
  if (range) {
    const from = order.indexOf(state.anchor);
    const to = order.indexOf(id);
    if (from >= 0 && to >= 0) {
      const picked = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      return { ...state, selectedId: id, picked };
    }
  }
  if (toggle) {
    const start = state.picked.length
      ? state.picked
      : [state.selectedId].filter((picked) => picked !== null && picked !== id);
    const picked = start.includes(id) ? start.filter((p) => p !== id) : [...start, id];
    return { ...state, selectedId: id, picked, anchor: id };
  }
  return { ...state, selectedId: id, picked: [], anchor: id };
}

function decodeBytes(base64) {
  if (!base64) return null;
  try {
    return decodeBase64Bytes(base64);
  } catch {
    return null;
  }
}

function decode(base64) {
  const decoded = decodeBytes(base64);
  return decoded ? decodeUtf8(decoded) : (base64 ?? "");
}

// True for a held HTTP request or response, whose edit is parsed.
const isHttpItem = (item) => item?.Type === "request" || item?.Type === "response";

function withText(item) {
  if (item.Type === "websocket") {
    const { text, editable } = editableWsPayload(item.Payload);
    return { ...item, text, editable };
  }
  // A stream message edits as its text form, its UTF-8 payload, or not at
  // all (hex); a trailer block as its "name: value" lines.
  if (item.Type === "stream") {
    const { text, textForm, editable, language } = editableText(item);
    return { ...item, text, textForm, editable, language };
  }
  if (item.Type === "trailer") {
    return { ...item, text: decode(item.Raw), editable: true };
  }
  const rawBytes = decodeBytes(item.Raw);
  const text = rawBytes ? decodeUtf8(rawBytes) : (item.Raw ?? "");
  return { ...item, text, rawBytes, protocol: heldProtocol(text, item.Type) };
}

const itemOf = (state, id) => state.items.find((item) => item.ID === id);

// What the api needs to shape an item's forward body: its type, and for a
// stream message whether it was edited as its text form.
function kindOf(state, id) {
  const item = itemOf(state, id);
  return item?.Type === "stream" ? { Type: item.Type, TextForm: item.textForm === true } : { Type: item?.Type };
}

/** The item's text as the researcher sees it: their edit, else as held. */
export function textOf(state, id) {
  return state.editsById[id] ?? itemOf(state, id)?.text ?? "";
}

/** True when the already-resolved item has an edit that differs from its held text. */
export function isItemDirty(state, item) {
  const edit = state.editsById[item?.ID];
  return edit !== undefined && item !== undefined && !sameLines(edit, item.text);
}

/** The parse error for an already-resolved item when dirty, else "". */
export function itemParseError(state, item) {
  return isItemDirty(state, item) ? (state.parseErrorsById[item.ID] || "") : "";
}

/** True when the item has an edit that differs from its held text. */
export function isDirty(state, id) {
  return isItemDirty(state, itemOf(state, id));
}

// Keeps only the entries of `byId` whose item is still held as the same
// kind: a response held under its forwarded request's id starts clean.
function keptFor(byId, before, items) {
  const keys = Object.keys(byId);
  if (keys.length === 0) return {};
  const beforeMap = new Map(before.map((item) => [item.ID, item.Type]));
  const nowMap = new Map(items.map((item) => [item.ID, item.Type]));
  const kept = {};
  for (const id of keys) {
    const wasType = beforeMap.get(id);
    if (wasType !== undefined && wasType === nowMap.get(id)) kept[id] = byId[id];
  }
  return kept;
}

// The item that takes the selection when `id` leaves: the next one in
// `order` that stays, else the previous one, else none.
function neighbourOf(order, id, stays) {
  const at = order.indexOf(id);
  if (at < 0) return null;
  for (let i = at + 1; i < order.length; i++) if (stays(order[i])) return order[i];
  for (let i = at - 1; i >= 0; i--) if (stays(order[i])) return order[i];
  return null;
}

// Moves the selection off items that left. A selected item that stays
// keeps it; only when nothing is selected does the oldest item take it.
function withItems(state, items) {
  const held = new Set(items.map((item) => item.ID));
  let { selectedId } = state;
  if (selectedId !== null && !held.has(selectedId)) {
    const order = state.items.map((item) => item.ID);
    selectedId = neighbourOf(order, selectedId, (id) => held.has(id));
  }
  if (selectedId === null) selectedId = items[0]?.ID ?? null;
  return {
    ...state,
    items,
    selectedId,
    picked: state.picked.filter((id) => held.has(id)),
    editsById: keptFor(state.editsById, state.items, items),
    parseErrorsById: keptFor(state.parseErrorsById, state.items, items),
    refusalsById: keptFor(state.refusalsById, state.items, items),
  };
}

// A hold's identity. A response is held under its request's id, so an id
// alone doesn't say which of the two arrived or left. Each is held once.
const holdOf = (item) => `${item.Type}:${item.ID}`;

// The state without the holds in `gone`; the same state when it has none.
function without(state, gone) {
  const items = state.items.filter((item) => !gone.has(holdOf(item)));
  return items.length === state.items.length ? state : withItems(state, items);
}

// Whether `a` was intercepted after `b`. Their times are RFC 3339 with up to
// nine decimals, more than a Date keeps.
function heldAfter(a, b) {
  const split = (time) => {
    const match = /^(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)?$/i.exec(time ?? "");
    if (!match) return [NaN, ""];
    return [Date.parse(`${match[1]}${match[3] ?? ""}`), (match[2] ?? "").padEnd(9, "0")];
  };
  const [atA, decimalsA] = split(a.InterceptedAt);
  const [atB, decimalsB] = split(b.InterceptedAt);
  return atA === atB ? decimalsA > decimalsB : atA > atB;
}

// `items` with each of `arrived` in its place in hold order.
function inHoldOrder(items, arrived) {
  const all = [...items];
  for (const item of arrived) {
    if (all.length === 0 || !heldAfter(all[all.length - 1], item)) {
      all.push(item);
      continue;
    }
    let at = all.length - 1;
    while (at > 0 && heldAfter(all[at - 1], item)) at--;
    all.splice(at, 0, item);
  }
  return all;
}

// How many of the holds that left are remembered.
const LEFT_KEPT = 10_000;

// "Forwarded 6 · 1 skipped · 1 gone · 1 failed", leaving out counts of zero.
function bulkText(kind, { done, skipped, gone, failed }) {
  const parts = [`${kind === "forward" ? "Forwarded" : "Dropped"} ${done}`];
  if (skipped) parts.push(`${skipped} skipped`);
  if (gone) parts.push(`${gone} gone`);
  if (failed) parts.push(`${failed} failed`);
  return parts.join(" · ");
}

/**
 * `interceptFlag` is the app's Intercept all flag, which the Marasi menu
 * and the Checkpoint page share.
 */
export function createCheckpointStore(api, { interceptFlag = writable(false) } = {}) {
  const store = writable(initialState());
  // The queue is read in full on load, on resync, after a failed action and
  // for an event that can't be applied; the events keep it current between.
  // One read runs at a time, with at most one more after it.
  let refreshInFlight = null;
  let refreshQueued = false;
  // What the events and this client's own answers say while a read runs:
  // { arrived: held items by holdOf, left: holds }. Its answer may be older.
  let sinceRead = null;
  // Whether the queue was read since the project opened.
  let loaded = false;
  // The holds that left, newest last: an event can say an item is held after
  // this client's own forward of it was answered.
  const left = new Set();

  function markLeft(hold) {
    left.delete(hold);
    left.add(hold);
    if (left.size > LEFT_KEPT) left.delete(left.values().next().value);
    sinceRead?.left.add(hold);
  }

  // A held response's request has left, whether or not its event came yet.
  const markAnswered = (item) => item.Type === "response" && markLeft(holdOf({ Type: "request", ID: item.ID }));

  async function runRefresh() {
    const since = (sinceRead = { arrived: new Map(), left: new Set() });
    try {
      const answer = await api.getItems();
      if (since !== sinceRead) return; // cleared meanwhile
      answer.forEach(markAnswered);
      const listed = answer.filter((item) => !since.left.has(holdOf(item)));
      for (const item of listed) left.delete(holdOf(item));
      const ids = new Set(listed.map((item) => item.ID));
      const arrived = [...since.arrived.values()].filter((item) => !left.has(holdOf(item)) && !ids.has(item.ID));
      loaded = true;
      store.update((state) => withItems(state, inHoldOrder(listed, arrived).map(withText)));
    } finally {
      if (since === sinceRead) sinceRead = null;
    }
  }

  function refresh() {
    if (refreshInFlight) {
      refreshQueued = true;
      return refreshInFlight;
    }
    const work = (async () => {
      try {
        await runRefresh();
        while (refreshQueued && refreshInFlight === work) {
          refreshQueued = false;
          await runRefresh();
        }
      } finally {
        if (refreshInFlight === work) refreshInFlight = null;
      }
    })();
    refreshInFlight = work;
    return work;
  }

  const reread = () => refresh().catch((err) => console.error("Reading Checkpoint items failed:", err));

  // Updates the store only when `change` returns another state.
  function change(run) {
    const before = get(store);
    const after = run(before);
    if (after !== before) store.set(after);
  }

  // This client's forward or drop of `holds` was answered: they left. A
  // response held under a forwarded request's id arrives as an event.
  function settled(holds) {
    holds.forEach(markLeft);
    change((state) => without(state, new Set(holds)));
  }

  /**
   * Applies a batch of stream events in one store update, in any order
   * relative to this client's own answers and to a running read. Each is
   * { held: item } (checkpoint.held, as getItems gives an item),
   * { left: { ID, Type, Reason } } (checkpoint.forwarded or .dropped), or {}
   * for one that can't be applied, which reads the queue again. An item
   * whose client left (reason "abandoned") is reported to onAbandon.
   */
  function onEvents(events) {
    const before = get(store);
    const arrived = new Map();
    const reports = [];
    let unread = false;
    for (const { held, left: gone } of events) {
      if (held) {
        markAnswered(held);
        arrived.set(holdOf(held), held);
      } else if (gone) {
        const hold = holdOf(gone);
        const item = gone.Reason === "abandoned" && !left.has(hold) && before.items.find((item) => holdOf(item) === hold);
        if (item) reports.push({ item, editLost: isDirty(before, item.ID) });
        markLeft(hold);
      } else unread = true;
    }
    for (const hold of arrived.keys()) if (left.has(hold)) arrived.delete(hold);
    for (const [hold, item] of arrived) sinceRead?.arrived.set(hold, item);
    change((state) => {
      const kept = without(state, left);
      // Until the first read lands, a newer item must not take the selection.
      if (!loaded) return kept;
      const known = new Set(kept.items.map((item) => item.ID));
      const added = [...arrived.values()].filter((item) => !known.has(item.ID));
      return added.length ? withItems(kept, inHoldOrder(kept.items, added.map(withText))) : kept;
    });
    if (unread || (!loaded && !sinceRead)) reread();
    for (const report of reports) for (const listener of abandonListeners) listener(report);
  }

  /**
   * proto.schema.changed: Marasi reads a held stream message's text form with
   * the schemas as they are now, so held ones are read again.
   */
  function onSchemasChanged() {
    if (get(store).items.some((item) => item.Type === "stream")) reread();
  }

  /**
   * Selects the item. `toggle` (⌘-click) adds it to the picks or removes
   * it; `range` (shift-click) picks from the anchor to it in `order`, the
   * ids as the view lists them, hold order by default.
   */
  function pick(id, { toggle = false, range = false, order = null } = {}) {
    store.update((state) =>
      picking(state, id, { toggle, range, order: order ?? state.items.map((item) => item.ID) }),
    );
  }

  /**
   * Keeps the researcher's text for the item until it leaves, and checks
   * that an HTTP item's text parses as its protocol's edit.
   */
  function edit(id, text) {
    store.update((state) => {
      const { [id]: _, ...refusalsById } = state.refusalsById;
      const item = itemOf(state, id);
      // Only an HTTP item's edit is checked here; Marasi checks the rest.
      const parseErrorsById = isHttpItem(item)
        ? { ...state.parseErrorsById, [id]: api.checkParse(text, item.Type, item.protocol) ?? "" }
        : state.parseErrorsById;
      return { ...state, editsById: { ...state.editsById, [id]: text }, parseErrorsById, refusalsById };
    });
  }

  // Runs a single forward or drop. An item that had already left is
  // removed and reported as "gone"; one Marasi refused stays held with the
  // reason (refusalOf) and is reported as "refused"; any other failure
  // reads the queue again, since the item may have left anyway, and
  // rethrows.
  async function settleOne(id, send, done) {
    const item = itemOf(get(store), id);
    const hold = item ? holdOf(item) : null;
    try {
      await send();
    } catch (err) {
      if (isCheckpointGone(err)) {
        if (hold) settled([hold]);
        return "gone";
      }
      if (err?.code === REFUSED) {
        store.update((state) => ({ ...state, refusalsById: { ...state.refusalsById, [id]: refusal(id, err) } }));
        return "refused";
      }
      await refresh();
      throw err;
    }
    if (hold) settled([hold]);
    return done;
  }

  /**
   * Forwards the item, edited if it is dirty, else as held. Resolves to
   * "forwarded", "unparsed" (not forwarded, since its edit doesn't parse),
   * "refused" (Marasi refused the edit; it stays held, see refusalOf) or
   * "gone" (it had already left).
   */
  async function forward(id, { interceptResponse = false } = {}) {
    const state = get(store);
    if (parseErrorOf(state, id)) return "unparsed";
    const body = isDirty(state, id) ? state.editsById[id] : "";
    return settleOne(id, () => api.forward(id, body, interceptResponse, kindOf(state, id)), "forwarded");
  }

  /**
   * Drops the item. Resolves to "dropped", "refused" (a stream message whose
   * direction can't carry a drop stays held) or "gone" (it had already left).
   */
  function drop(id) {
    return settleOne(id, () => api.drop(id), "dropped");
  }

  /**
   * Forward n or Drop n over `ids`, frozen at the click: items held during
   * it stay held. Forward skips items whose edit doesn't parse. Resolves to
   * { done, skipped, gone, failed, text }, where gone counts items that had
   * already left, failed those still held because their forward or drop
   * failed, and text reads like "Forwarded 6 · 1 skipped · 1 gone · 1 failed".
   */
  async function bulk(kind, ids) {
    const snapshot = [...ids];
    const state = get(store);
    const skipped = kind === "forward" ? snapshot.filter((id) => parseErrorOf(state, id)) : [];
    const sent = snapshot.filter((id) => !skipped.includes(id));
    const holds = sent.map((id) => itemOf(state, id)).filter(Boolean).map(holdOf);
    let result = { Done: 0, Gone: 0, Failed: 0 };
    if (sent.length) {
      try {
        result =
          kind === "forward"
            ? await api.forwardMany(
                sent.map((id) => ({
                  ID: id,
                  ...kindOf(state, id),
                  Body: isDirty(state, id) ? state.editsById[id] : "",
                })),
              )
            : await api.dropMany(sent);
      } catch (err) {
        // The call failed; the queue says which are still held.
        await refresh();
        throw err;
      }
      // Failed items stay held with their edits, so only the queue knows
      // which left.
      if (result.Failed) await refresh();
      else settled(holds);
    }
    const counts = {
      done: result.Done,
      skipped: skipped.length,
      gone: result.Gone,
      failed: result.Failed ?? 0,
    };
    return { ...counts, text: bulkText(kind, counts) };
  }

  const abandonListeners = new Set();

  /** Calls `listener` with each abandon report. Returns the unsubscribe function. */
  function onAbandon(listener) {
    abandonListeners.add(listener);
    return () => abandonListeners.delete(listener);
  }

  const setStreamIntercept = (on) => store.update((state) => ({ ...state, streamIntercept: on }));

  // Reads the queue, Intercept all and Stream intercept.
  async function populate() {
    const [flags] = await Promise.all([api.getFlags(), refresh()]);
    interceptFlag.set(flags.intercept);
    setStreamIntercept(flags.streamIntercept);
  }

  /**
   * checkpoint.updated (toCheckpointFlags): another client may have turned
   * Intercept all or Stream intercept over. A flag the event leaves out
   * stays as it was.
   */
  function onUpdated({ intercept, streamIntercept } = {}) {
    if (typeof intercept === "boolean") interceptFlag.set(intercept);
    if (typeof streamIntercept === "boolean") setStreamIntercept(streamIntercept);
  }

  /** Turns Intercept all on or off. Resolves to the new state. */
  async function toggleIntercept() {
    const flag = await api.toggleIntercept();
    interceptFlag.set(flag);
    return flag;
  }

  /** Turns Stream intercept on or off. Resolves to the new state. */
  async function toggleStreamIntercept() {
    const flag = await api.toggleStreamIntercept();
    setStreamIntercept(flag);
    return flag;
  }

  // Forgets the project's items and edits, and ignores replies still on
  // their way, before another project opens.
  function clear() {
    sinceRead = null;
    loaded = false;
    left.clear();
    refreshQueued = false;
    refreshInFlight = null;
    store.set(initialState());
  }

  // Hydrates the queue and flags directly from a GET /project/bootstrap snapshot.
  function hydrate(list) {
    if (!list) return populate();
    sinceRead = null;
    refreshQueued = false;
    refreshInFlight = null;
    const items = (list.items ?? []).map(toCheckpointItem);
    items.forEach(markAnswered);
    for (const item of items) left.delete(holdOf(item));
    loaded = true;
    store.update((state) => ({
      ...withItems(state, inHoldOrder([], items).map(withText)),
      streamIntercept: list.stream_intercept === true,
    }));
    interceptFlag.set(list.intercept === true);
  }

  return {
    subscribe: store.subscribe,
    populate,
    hydrate,
    // The held items and the flag again after a stream reset; edits, picks
    // and the selection stay with the items still held.
    resync: populate,
    clear,
    toggleIntercept,
    toggleStreamIntercept,
    onEvents,
    onSchemasChanged,
    onAbandon,
    onUpdated,
    pick,
    edit,
    forward,
    drop,
    bulk,
  };
}
