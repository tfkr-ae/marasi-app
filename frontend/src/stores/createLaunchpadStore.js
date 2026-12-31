// The Launchpad store: launchpads, their entries, and one Launchpad draft per
// launchpad. Every backend call goes through the injected `api` (see
// launchpadStore.js for the service client one), so this module loads under node --test.
import { writable } from "svelte/store";
import { isAborted, isSuperseded } from "../lib/service/errors.js";
import { readAnswered } from "./answeredRead.js";
import { findConnection, moveConnection, putConnection, replaceConnection, takeConnections, withSent } from "./launchpadConnections.js";
import { sameLines } from "../lib/sameLines.js";
import { COMPARE_SIDES } from "../lib/launchpad/compare.js";
import { entrySearchQuery } from "../lib/launchpad/entrySearch.js";
import * as selecting from "../lib/launchpad/entrySelection.js";
import { leavesOrder, marasiMoveRefusal } from "../lib/launchpad/entryMove.js";
import { entryLabel } from "../lib/launchpad/format.js";
import { normalizeHost } from "../lib/launchpad/hosts.js";
import { launchingIds, pendingLaunchIDs } from "../lib/launchPending.js";
import { DEFAULT_SEND, addressText, connectBody, connectProblem, launchURL, parseTarget, sendProblem, sendsAlike, targetText } from "../lib/launchpad/sending.js";
import { connectionProblem, freeName, isOpen, reopenBody } from "../lib/launchpad/connections.js";
import { sentHow } from "../lib/launchpad/entrySent.js";
import { hexKeeps, hexOfBytes, hexOfTyped, isText } from "../lib/launchpad/draftHex.js";
import { decodeBase64Text, encodeBase64Text } from "../lib/service/bytes.js";
import { streamRequestOpenError } from "../lib/launchpad/streamRequestOpen.js";

// Entry search through Marasi: `matches` holds entry ids by launchpad id,
// `status` is idle, loading, done or error.
const IDLE_SEARCH = { status: "idle", matches: null, error: null };

/** Milliseconds the search box waits after a keystroke before asking Marasi. */
export const ENTRY_SEARCH_DELAY = 250;

/**
 * How long the store waits after another client's entry changes (links,
 * unlinks, moves, bulk changes) before reading the launchpads they touch,
 * so a burst reads each once.
 */
export const LAUNCHPAD_SETTLE_MS = 300;

// The draft an empty launchpad starts from. Its line endings are the ones a
// request typed from it is sent with (lib/prettify/lineEndings.js).
export const BLANK_REQUEST = "GET / HTTP/1.1\r\nHost: \r\n\r\n";

// The state maps keyed by launchpad id. A deleted launchpad leaves all of them.
const PER_LAUNCHPAD_KEYS = [
  "entriesByLaunchpad",
  "selectedEntryByLaunchpad",
  "draftsByLaunchpad",
  "unseenByLaunchpad",
  // The id of the launch that began last, pending or not. A quick launch's
  // events come in one read of the stream, so whoever draws the state may
  // never see it pending; this tells them that it was launched.
  "latestLaunchByLaunchpad",
];

function initialState(projectStateVersion = 0) {
  return {
    projectStateVersion,
    launchpads: [],
    ...Object.fromEntries(PER_LAUNCHPAD_KEYS.map((key) => [key, {}])),
    // Launches by launch id, which is also their entry's UUID (Marasi
    // docs/adr/2026-10-13-launches-are-tracked-and-cancellable.md): { ID, LaunchpadID, Status, Reason }.
    launchesById: {},
    detailsById: {},
    selectedLaunchpadId: null,
    // The Entry selection (entrySelection.js): one launchpad at a time.
    entrySelection: selecting.NO_ENTRY_SELECTION,
    search: "",
    entrySearch: IDLE_SEARCH,
    compare: null,
    // Dirty drafts of launchpads another client deleted, kept until the
    // researcher restores or discards them:
    // [{ launchpadId, name, ...the draft without its seededFrom }].
    orphanedDrafts: [],
    // Whether Advanced is on (the saved choice, app-wide), and whether the
    // service has launch connections, which came with launch targets: null
    // until it is asked, false for an older Marasi.
    advanced: false,
    launchConnections: null,
    // The project's launch connections (toConnection in launchpadApi.js, each
    // with a name of its own), oldest first: the open ones, and those that
    // closed until they are removed or reconnected.
    connections: [],
    // What is being connected: launchpad ids for Connect, connection ids for Reconnect.
    connecting: [],
  };
}

// Applies `fn` to every per-launchpad map in state.
function mapPerLaunchpad(state, fn) {
  return Object.fromEntries(
    PER_LAUNCHPAD_KEYS.map((key) => [key, fn(state[key])]),
  );
}

// A Launchpad draft: the raw request, the entry it was seeded from (null for
// a blank one), whether it launches over HTTPS, and its send settings
// (lib/launchpad/sending.js; absent until one is set). The last two come
// from `previous`, the draft it replaces. `exact` is set once it was edited
// as Raw or Hex: its bytes then count, and not just its text (isDraftDirty).
// `hex` (lib/launchpad/draftHex.js) holds its bytes while Hex is open.
// `tookFrom` is the entry it was seeded from once the settings are, or were
// at first, the ones that entry was sent with (takeSent).
function makeDraft(raw, seededFrom, previous) {
  const draft = { raw, seededFrom, useHttps: previous?.useHttps ?? true };
  if (previous?.send) draft.send = previous.send;
  if (seededFrom && previous?.tookFrom === seededFrom) draft.tookFrom = seededFrom;
  return draft;
}

/** Whether Advanced is on and its controls work on this Marasi. */
export const advancedShown = (state) => state.advanced && state.launchConnections !== false;

/** Whether Advanced is on but this Marasi is too old for it. */
export const needsMarasiUpdate = (state) => state.advanced && state.launchConnections === false;

// Why Advanced can't be turned off, or null: a plain launch sends text, which
// can't hold the open draft's bytes, or ones edited in another launchpad.
function advancedKept(state) {
  if (!advancedShown(state)) return null;
  const { selectedLaunchpadId, draftsByLaunchpad, launchpads } = state;
  const kept = hexKeeps(draftsByLaunchpad[selectedLaunchpadId]?.hex);
  if (kept) return kept;
  const other = Object.keys(draftsByLaunchpad).find((id) => hexKeeps(draftsByLaunchpad[id].hex) && isDraftDirty(state, id));
  return other ? `"${launchpads.find((launchpad) => launchpad.ID === other)?.Name}" has bytes that aren't text` : null;
}

/** The launchpad's send settings, every field present. */
export const sendOf = (state, launchpadId) => ({
  ...DEFAULT_SEND,
  ...state.draftsByLaunchpad[launchpadId]?.send,
});

/**
 * How the launchpad's draft is written and sent: "http", or the exact bytes
 * as "raw" text or as "hex". HTTP while Advanced is off, whatever the draft
 * keeps for later.
 */
export function viewOf(state, launchpadId) {
  if (!advancedShown(state) || !sendOf(state, launchpadId).raw) return "http";
  return state.draftsByLaunchpad[launchpadId].hex ? "hex" : "raw";
}

/** The request a draft sends as text to read, such as its Host: approximate where its bytes aren't text. */
export const sentText = ({ raw, hex }) => (hex?.base64 && !hex.isText ? decodeBase64Text(hex.base64) : raw);

/** The launch connection the launchpad's launches use, open or closed, or null for a new one each. */
export const connectionOf = (state, launchpadId) =>
  advancedShown(state) ? findConnection(state, sendOf(state, launchpadId).connectionId) : null;

/** Whether the launchpad's launches go over TLS: its connection's, or else its HTTPS choice. */
export const httpsOf = (state, launchpadId) =>
  connectionOf(state, launchpadId)?.TLS ?? state.draftsByLaunchpad[launchpadId]?.useHttps ?? true;

/** The URL the launchpad's draft launches to (`launchURL`), or null without a draft or a host. */
export function launchURLOf(state, launchpadId) {
  const draft = state.draftsByLaunchpad[launchpadId];
  if (!draft) return null;
  const send = advancedShown(state) ? sendOf(state, launchpadId) : null;
  return launchURL({ raw: send?.raw ? sentText(draft) : draft.raw, useHttps: draft.useHttps, send, connection: connectionOf(state, launchpadId) });
}

/** Why no connection can be opened to where the launchpad's draft would go, { field, text }, or null. */
export function connectProblemOf(state, launchpadId) {
  const draft = state.draftsByLaunchpad[launchpadId];
  return draft ? connectProblem({ ...draft, raw: sentText(draft) }) : null;
}

/**
 * What the target's controls show of launch connections: the launchpad's own
 * (`current`, or null) and the project's (`all`), what is being opened (as
 * state.connecting), and why none can be opened to where the draft would go.
 */
export const connectionsOf = (state, launchpadId) => ({
  current: connectionOf(state, launchpadId),
  all: state.connections,
  opening: state.connecting,
  problem: connectProblemOf(state, launchpadId),
});

/**
 * Why the launchpad's draft can't be sent as it is set, { field, text }, or
 * null. `field` is "hex" for its bytes and "connection" for a connection
 * that is closed or can't carry it.
 */
export function sendProblemOf(state, launchpadId) {
  const draft = state.draftsByLaunchpad[launchpadId];
  if (!draft) return null;
  if (advancedShown(state)) {
    // Bytes that aren't text can be sent, but not hex that isn't whole.
    if (draft.hex?.base64 === null) return { field: "hex", text: hexKeeps(draft.hex) };
    const send = sendOf(state, launchpadId);
    if (send.connectionId) {
      const text = connectionProblem(connectionOf(state, launchpadId), { raw: sentText(draft), exact: send.raw });
      return text ? { field: "connection", text } : null;
    }
    return sendProblem({ ...draft, raw: sentText(draft) });
  }
  // This Marasi turned out too old for them, and a plain launch would send
  // the text they were last.
  const kept = hexKeeps(draft.hex);
  return kept && isDraftDirty(state, launchpadId) ? { field: "hex", text: kept } : null;
}

/** The raw request a launchpad's draft was seeded from. */
export function seededRaw(state, launchpadId) {
  const draft = state.draftsByLaunchpad[launchpadId];
  if (!draft?.seededFrom) return BLANK_REQUEST;
  return state.detailsById[draft.seededFrom]?.Request?.Raw ?? "";
}

// The bytes, as base64, of the request a draft was seeded from.
function seededBase64(state, draft) {
  if (!draft.seededFrom) return encodeBase64Text(BLANK_REQUEST);
  const request = state.detailsById[draft.seededFrom]?.Request;
  return request?.StoredBase64 ?? encodeBase64Text(request?.Raw);
}

// Whether a request's text holds its stored bytes. Asked on every change of a
// draft, so each answer is kept.
const heldByText = new WeakMap();
function textHolds(request) {
  if (!request?.StoredBase64) return true;
  let held = heldByText.get(request);
  if (held === undefined) heldByText.set(request, (held = isText(request.StoredBase64)));
  return held;
}
const seedIsText = (state, draft) => !draft.seededFrom || textHolds(state.detailsById[draft.seededFrom]?.Request);

/**
 * True when the launchpad's draft differs from the request it was seeded
 * from: its text does, line endings aside, or it was edited as Raw or Hex
 * and its bytes do.
 */
export function isDraftDirty(state, launchpadId) {
  const draft = state.draftsByLaunchpad[launchpadId];
  if (!draft) return false;
  if (draft.seededFrom && !state.detailsById[draft.seededFrom]) return false;
  if (draft.exact && draft.hex) return draft.hex.base64 !== seededBase64(state, draft);
  const seed = seededRaw(state, launchpadId);
  if (!sameLines(draft.raw, seed)) return true;
  // The text of an entry whose bytes aren't text can look the same as theirs.
  return Boolean(draft.exact) && (draft.raw !== seed || !seedIsText(state, draft));
}

// A draft of entry `seededFrom`'s request, sent as `raw` with the bytes
// `base64` (its text's when not given). It opens in Hex if `previous` was, or
// if Advanced is on and text can't hold the bytes.
function seededDraft(state, { raw, base64 }, seededFrom, previous) {
  const draft = makeDraft(raw, seededFrom, previous);
  const forced = advancedShown(state) && Boolean(base64) && !isText(base64);
  if (!previous?.hex && !forced) return draft;
  return { ...draft, hex: hexOfBytes(base64 ?? encodeBase64Text(raw)), send: { ...DEFAULT_SEND, ...draft.send, raw: true } };
}

// The state with launchpad `launchpadId`'s draft in Hex where it must be: with
// Advanced on, the unedited draft of an entry whose bytes aren't text. As
// text, an edit or a launch would replace them without a word.
function openInHex(state, launchpadId) {
  const draft = state.draftsByLaunchpad[launchpadId];
  if (!advancedShown(state) || !draft || viewOf(state, launchpadId) === "hex") return state;
  if (seedIsText(state, draft) || isDraftDirty(state, launchpadId)) return state;
  const seed = { raw: draft.raw, base64: seededBase64(state, draft) };
  return {
    ...state,
    draftsByLaunchpad: { ...state.draftsByLaunchpad, [launchpadId]: seededDraft(state, seed, draft.seededFrom, draft) },
  };
}

// With Advanced on, a draft takes how its entry was sent, once: what is
// changed after that stays.
function takeSent(state, draft) {
  if (!advancedShown(state) || !draft.seededFrom || draft.tookFrom === draft.seededFrom) return draft;
  const how = sentHow(state.detailsById[draft.seededFrom]);
  return how ? { ...withSent(state, draft, how), tookFrom: draft.seededFrom } : draft;
}

// The state once Advanced shows: every draft that isn't unsaved takes how its
// entry was sent, and is in Hex where it must be.
function onAdvancedShown(state) {
  if (!advancedShown(state)) return state;
  const drafts = Object.entries(state.draftsByLaunchpad).map(([id, draft]) => [id, isDraftDirty(state, id) ? draft : takeSent(state, draft)]);
  return Object.keys(state.draftsByLaunchpad).reduce(openInHex, { ...state, draftsByLaunchpad: Object.fromEntries(drafts) });
}

/** How the launchpad's selected entry was sent (sentHow), or null. */
export const sentOf = (state, launchpadId) => sentHow(state.detailsById[state.selectedEntryByLaunchpad[launchpadId]]);

/**
 * Whether to offer Use: a launch would go out another way than the selected
 * entry did. With Advanced off, that is any entry but a plain one.
 */
export function offersSent(state, launchpadId) {
  const draft = state.draftsByLaunchpad[launchpadId];
  const how = sentOf(state, launchpadId);
  if (!draft || !how || state.launchConnections === false) return false;
  if (!state.advanced) return !how.plain;
  const now = { ...draft, raw: sentText(draft) };
  return !sendsAlike(now, withSent(state, now, how));
}

/**
 * How many unsaved drafts closing the project would lose: dirty drafts and
 * those kept from launchpads another client deleted.
 */
export function unsavedDraftCount(state) {
  return dirtyLaunchpadIds(state).length + (state.orphanedDrafts?.length ?? 0);
}

/** IDs of launchpads whose draft would be lost by closing the project. */
export function dirtyLaunchpadIds(state) {
  return Object.keys(state.draftsByLaunchpad).filter((id) =>
    isDraftDirty(state, id),
  );
}

/** True when the entry is in the Entry selection. */
export function isEntrySelected(state, launchpadId, entryId) {
  const selection = state.entrySelection;
  return selection.launchpadId === launchpadId && selection.ids.includes(entryId);
}

/** The Entry selection's entry ids in entry order. */
export function selectedEntryIds(state) {
  const { launchpadId, ids } = state.entrySelection;
  const selected = new Set(ids);
  return entryIdsOf(state, launchpadId).filter((id) => selected.has(id));
}

/**
 * How the entry's launch went: { Status, Reason } with Status pending,
 * completed, cancelled or failed, or null for an entry that was not
 * launched. Live launch events win over the outcome stored in the entry's
 * metadata (`launch.{status,reason}`). Pass the entry when you have it.
 */
export function launchOf(state, entryId, entry = undefined) {
  const live = state.launchesById[entryId];
  if (live) return { Status: live.Status, Reason: live.Reason || "" };
  const detailLaunch = state.detailsById[entryId]?.Metadata?.launch;
  if (detailLaunch?.status) return { Status: detailLaunch.status, Reason: detailLaunch.reason || "" };
  const found = entry ?? Object.values(state.entriesByLaunchpad).flat().find((item) => item.ID === entryId);
  const stored = found?.Metadata?.launch;
  if (!stored?.status) return null;
  return { Status: stored.status, Reason: stored.reason || "" };
}

/**
 * The ids of `ids` still launching from `launchpadId`: their launch is
 * pending and was launched from it. Marasi refuses to move such an entry to
 * another launchpad or remove it (marasi docs/adr/2026-10-18-a-pending-launchs-pair-stays-in-its-launchpad.md).
 */
export function pendingEntryIds(state, launchpadId, ids) {
  return launchingIds(Object.values(state.launchesById), ids, launchpadId);
}

/** The launchpad's newest pending launch, or null. */
export function pendingLaunchOf(state, launchpadId) {
  return (
    Object.values(state.launchesById)
      .filter((launch) => launch.LaunchpadID === launchpadId && launch.Status === "pending")
      .at(-1) ?? null
  );
}

// Records a launch. A late "pending" never overrides a terminal state, since
// the launch call's reply can arrive after the launch's end event.
function recordLaunch(state, launch) {
  if (!launch?.ID) return state;
  const known = state.launchesById[launch.ID];
  if (known && known.Status !== "pending" && launch.Status === "pending") {
    return state;
  }
  const launchpadId = launch.LaunchpadID ?? known?.LaunchpadID;
  return {
    ...state,
    latestLaunchByLaunchpad:
      known || !launchpadId
        ? state.latestLaunchByLaunchpad
        : { ...state.latestLaunchByLaunchpad, [launchpadId]: launch.ID },
    launchesById: {
      ...state.launchesById,
      [launch.ID]: {
        ID: launch.ID,
        LaunchpadID: launchpadId,
        Status: launch.Status,
        Reason: launch.Reason || "",
      },
    },
  };
}

// The bytes, as base64, of a draft or of { raw, base64 }. Null for hex that isn't whole.
const bytesOf = (from) => (from?.hex ? from.hex.base64 : (from?.base64 ?? encodeBase64Text(from?.raw)));

function withDraft(state, launchpadId, entryId, draft) {
  return {
    ...state,
    selectedEntryByLaunchpad: { ...state.selectedEntryByLaunchpad, [launchpadId]: entryId },
    draftsByLaunchpad: { ...state.draftsByLaunchpad, [launchpadId]: draft },
  };
}

// Selects a launched entry and reseeds the draft from the request as sent,
// unless the researcher edited the draft after launching.
// `sent` and `launched` are { raw, base64 }: the request as stored, and the
// draft when it was launched, `base64` null for a text, and `advanced` when
// its send settings went out with it.
function selectLaunched(state, launchpadId, entryId, sent, launched) {
  const draft = state.draftsByLaunchpad[launchpadId];
  const edited = draft?.hex || launched.base64 ? bytesOf(draft) !== bytesOf(launched) : draft?.raw !== launched.raw;
  const next = edited ? makeDraft(draft?.raw, entryId, draft) : seededDraft(state, sent, entryId, draft);
  if (edited && draft?.exact) next.exact = true;
  if (edited && draft?.hex) next.hex = draft.hex;
  // Sent with the draft's settings, which stay, changed since or not.
  if (launched.advanced) next.tookFrom = entryId;
  return withDraft(state, launchpadId, entryId, next);
}

// The launchpad's entry ids in entry order.
const entryIdsOf = (state, launchpadId) =>
  (state.entriesByLaunchpad[launchpadId] || []).map((entry) => entry.ID);

function without(map, key) {
  const copy = { ...map };
  delete copy[key];
  return copy;
}

// The entry-list row for a request that has not been answered yet.
function entryFromRequest(request) {
  return {
    ID: request.ID,
    Number: request.Number,
    Scheme: request.Scheme,
    Method: request.Method,
    Host: request.Host,
    Path: request.Path,
    Status: "",
    StatusCode: 0,
    ContentType: "",
    Length: "",
    Metadata: request.Metadata || {},
    RequestedAt: request.RequestedAt,
    RespondedAt: null,
    Note: "",
  };
}

// Updates one launchpad's summary: EntryCount and LastStatusCode come from
// Marasi's launchpad list, and NewestEntryID names the entry LastStatusCode
// follows once a live arrival made it the newest.
function updateSummary(launchpads, launchpadId, fields) {
  return launchpads.map((launchpad) =>
    launchpad.ID === launchpadId ? { ...launchpad, ...fields } : launchpad,
  );
}

// The newest of `entries` by capture: the highest pair number. Entry order
// is the researcher's, so the last entry need not be the newest. Among
// entries without a number, the later one wins.
function newestByCapture(entries) {
  const rank = (entry) => entry.Number ?? -Infinity;
  return (entries || []).reduce(
    (newest, entry) => (!newest || rank(entry) >= rank(newest) ? entry : newest),
    null,
  );
}

/** The launchpad's newest loaded entry by capture, or null. */
export function newestEntryOf(state, launchpadId) {
  return newestByCapture(state.entriesByLaunchpad[launchpadId]);
}

/**
 * Whether the connected Marasi service reports launchpad host summaries.
 * True when there are zero launchpads or every launchpad has a Hosts array;
 * false once any launchpad lacks Hosts (older Marasi).
 */
export function launchpadHostsSupported(state) {
  const launchpads = state?.launchpads ?? [];
  return launchpads.length === 0 || launchpads.every((launchpad) => Array.isArray(launchpad.Hosts));
}

// Distinct lowercased non-empty hosts across `entries`, ordered by frequency
// descending, tie-broken by newest capture ID descending, then alphabetically.
function hostsOfEntries(entries) {
  const stats = new Map();
  for (const entry of entries || []) {
    const host = normalizeHost(entry?.Host);
    if (!host) continue;
    const id = String(entry.ID ?? "");
    const existing = stats.get(host);
    if (!existing) {
      stats.set(host, { host, count: 1, maxId: id });
    } else {
      existing.count += 1;
      if (id > existing.maxId) existing.maxId = id;
    }
  }
  return [...stats.values()]
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.maxId !== a.maxId) return a.maxId < b.maxId ? 1 : -1;
      return a.host < b.host ? -1 : a.host > b.host ? 1 : 0;
    })
    .map((item) => item.host);
}

// Recomputes Hosts when a live request arrives: exact from loaded entries, or
// updated in place for unloaded launchpads; untouched when the service lacks Hosts.
function hostsOnArrival(launchpad, entries, request) {
  if (!Array.isArray(launchpad?.Hosts)) return undefined;
  if (entries) return hostsOfEntries([...entries, entryFromRequest(request)]);
  const host = normalizeHost(request?.Host);
  if (!host) return launchpad.Hosts;
  if (launchpad.Hosts.length === 0 || (launchpad.EntryCount ?? 0) === launchpad.Hosts.length) {
    return [host, ...launchpad.Hosts.filter((existing) => existing !== host)];
  }
  return launchpad.Hosts.includes(host) ? launchpad.Hosts : [...launchpad.Hosts, host];
}

// The summary of a freshly loaded entry list. Like Marasi's LastStatusCode,
// it follows the newest entry by capture, and a status code of 0 or below
// (awaiting, or -1 for a launch that ended without a response) is none.
function summaryOfEntries(entries) {
  const newest = newestByCapture(entries);
  return {
    EntryCount: entries.length,
    LastStatusCode: newest?.StatusCode > 0 ? newest.StatusCode : null,
    NewestEntryID: newest?.ID ?? null,
    Hosts: hostsOfEntries(entries),
  };
}

// The launchpad a launched pair belongs to, from its launch: launch events
// and this store's own launches name it. Pair metadata is not read, since
// Marasi leaves it stale when an entry moves.
const launchpadOfLaunch = (state, id) => state.launchesById[id]?.LaunchpadID;

// A request from the layout's "request" event. A launched request goes to its
// launch's launchpad; anything else is ignored.
function arriveRequest(state, request) {
  const launchpadId = launchpadOfLaunch(state, request?.ID);
  if (!launchpadId) return state;
  const launchpad = state.launchpads.find((item) => item.ID === launchpadId);
  if (!launchpad) return state;
  const entries = state.entriesByLaunchpad[launchpadId];
  if (entries?.some((entry) => entry.ID === request.ID)) return state;
  if (state.detailsById[request.ID]) return state;
  const nextHosts = hostsOnArrival(launchpad, entries, request);
  return {
    ...state,
    launchpads: updateSummary(state.launchpads, launchpadId, {
      EntryCount: (launchpad.EntryCount ?? entries?.length ?? 0) + 1,
      LastStatusCode: null,
      NewestEntryID: request.ID,
      ...(nextHosts !== undefined ? { Hosts: nextHosts } : {}),
    }),
    detailsById: {
      ...state.detailsById,
      [request.ID]: { Request: request, Response: null, Metadata: {} },
    },
    // Unloaded entry lists pick the request up when they load.
    entriesByLaunchpad: entries
      ? {
          ...state.entriesByLaunchpad,
          [launchpadId]: [...entries, entryFromRequest(request)],
        }
      : state.entriesByLaunchpad,
    unseenByLaunchpad:
      launchpadId === state.selectedLaunchpadId
        ? state.unseenByLaunchpad
        : {
            ...state.unseenByLaunchpad,
            [launchpadId]: (state.unseenByLaunchpad[launchpadId] || 0) + 1,
          },
  };
}

// A response from the layout's "response" event, for a pair whose details are
// loaded: a launched one, or one linked while it still waited.
function arriveResponse(state, response) {
  const details = state.detailsById[response?.ID];
  if (!details) return state;
  const launchpadId = launchpadOfLaunch(state, response.ID);
  if (!launchpadId && details.Response) return state;
  const newest = state.launchpads.find((item) => item.ID === launchpadId)?.NewestEntryID;
  const streamed = response.Streamed ?? details.Streamed ?? null;
  return {
    ...state,
    launchpads:
      newest === response.ID
        ? updateSummary(state.launchpads, launchpadId, {
            LastStatusCode: response.StatusCode || null,
          })
        : state.launchpads,
    detailsById: {
      ...state.detailsById,
      [response.ID]: {
        ...details,
        Response: response,
        ...(streamed ? { Streamed: streamed } : {}),
      },
    },
    entriesByLaunchpad: answerEntries(state.entriesByLaunchpad, response, streamed),
  };
}

// Patches one entry in every loaded list that holds it; returns the same
// object when none does.
function patchEntries(entriesByLaunchpad, id, patch) {
  const lists = Object.entries(entriesByLaunchpad).filter(([, entries]) => entries.some((entry) => entry.ID === id));
  if (!lists.length) return entriesByLaunchpad;
  return {
    ...entriesByLaunchpad,
    ...Object.fromEntries(
      lists.map(([launchpadId, entries]) => [
        launchpadId,
        entries.map((entry) => (entry.ID === id ? { ...entry, ...patch } : entry)),
      ]),
    ),
  };
}

// Puts the response's status, type and size on its entry in every loaded list
// that has it.
function answerEntries(entriesByLaunchpad, response, streamed = response.Streamed) {
  return patchEntries(entriesByLaunchpad, response.ID, {
    Status: response.Status,
    StatusCode: response.StatusCode,
    ContentType: response.ContentType,
    Length: response.Length,
    RespondedAt: response.RespondedAt,
    ...(streamed ? { Streamed: streamed } : {}),
  });
}

// Patches a streamed pair's Streamed state on loaded entries and details.
// Fast-paths when the pair isn't in any loaded launchpad or details cache.
function patchStreamedPair(state, { ID, Streamed } = {}) {
  const entriesByLaunchpad = patchEntries(state.entriesByLaunchpad, ID, { Streamed });
  const existing = state.detailsById[ID];
  if (entriesByLaunchpad === state.entriesByLaunchpad && !existing) return state;
  const detailsById = existing ? { ...state.detailsById, [ID]: { ...existing, Streamed } } : state.detailsById;
  return { ...state, entriesByLaunchpad, detailsById };
}

/**
 * `advanced` is the saved choice of Advanced, a boolean store with `set`
 * (launchpadStore.js binds the workspace layout's).
 */
export function createLaunchpadStore(api, { advanced = writable(false) } = {}) {
  let projectStateVersion = 0;
  let populatedVersion = -1;
  // Launches from this store whose entry has not arrived yet, by launch id:
  // { launchpadId, raw, base64, advanced }, the last three what it sent (selectLaunched). Their entry is selected when it arrives.
  const awaitingEntry = new Map();
  // Launchpad ids this store is deleting right now, so our own launchpad.deleted
  // SSE echo isn't mistaken for another client's delete.
  const deletingIds = new Set();
  let current = initialState();
  const { subscribe, set: setStore } = writable(current);

  // Guard against no-op updates: Svelte 4's safe_not_equal treats identical
  // object references as unequal, so skipping unchanged state stops
  // broadcasting on every non-Launchpad traffic event app-wide.
  function set(next) {
    if (next === current) return;
    current = next;
    setStore(next);
  }
  function update(fn) {
    set(fn(current));
  }

  // Resetting the workspace layout sets the saved choice without asking
  // setAdvanced, so what refuses that puts it back on.
  advanced.subscribe((on) => {
    if (current.advanced === on) return;
    if (!on && advancedKept(current)) advanced.set(true);
    else update((state) => onAdvancedShown({ ...state, advanced: on }));
  });

  // Entry search: one debounced Marasi query per settled term. Every new
  // term bumps searchSeq and aborts any in-flight search on Marasi, so only
  // one search stays active and older answers are dropped.
  let searchTimer = null;
  let searchSeq = 0;
  let searchController = null;

  function abortSearch() {
    searchController?.abort();
    searchController = null;
  }

  function setEntrySearch(entrySearch) {
    update((state) => ({ ...state, entrySearch }));
  }

  function setSearch(search) {
    clearTimeout(searchTimer);
    searchTimer = null;
    abortSearch();
    const seq = ++searchSeq;
    const { query, error } = entrySearchQuery(search);
    update((state) => ({
      ...state,
      search,
      entrySearch: query
        ? // Earlier matches stay listed until the new answer replaces them.
          { ...state.entrySearch, status: "loading", error: null }
        : error
          ? { status: "error", matches: null, error }
          : IDLE_SEARCH,
    }));
    if (query) searchTimer = setTimeout(() => runEntrySearch(seq, query), ENTRY_SEARCH_DELAY);
  }

  async function runEntrySearch(seq, query) {
    const version = projectStateVersion;
    const fresh = () => seq === searchSeq && version === projectStateVersion;
    abortSearch();
    const controller = new AbortController();
    searchController = controller;
    let result;
    try {
      result = await api.searchEntries(query, { signal: controller.signal });
    } catch (err) {
      if (isAborted(err)) return;
      if (fresh()) setEntrySearch({ status: "error", matches: null, error: `Entry search failed: ${err}` });
      return;
    } finally {
      if (searchController === controller) searchController = null;
    }
    if (!fresh()) return;
    if (result?.QueryError) {
      setEntrySearch({ status: "error", matches: null, error: result.QueryError.Message });
      return;
    }
    const matches = result?.EntriesByLaunchpad || {};
    setEntrySearch({ status: "done", matches, error: null });
    // Matching rows need their launchpad's entries for numbering.
    await Promise.all(
      Object.keys(matches)
        .filter((id) => !current.entriesByLaunchpad[id])
        .map((id) => loadEntries(id)),
    );
  }

  // Selects a launch's entry once it is in the store. A launch that ended
  // before Marasi sent its request event (cancelled early, for example) is
  // stored without one, so its launchpad's entries are reloaded.
  async function selectArrivedLaunch(launchId) {
    const awaiting = awaitingEntry.get(launchId);
    if (!awaiting) return;
    const { launchpadId } = awaiting;
    const version = projectStateVersion;
    let details = current.detailsById[launchId];
    if (!details) {
      if (current.launchesById[launchId]?.Status === "pending") return;
      const entries = await loadEntries(launchpadId);
      if (version !== projectStateVersion) return;
      if (!entries.some((entry) => entry.ID === launchId)) return;
      details = await ensureDetails(launchId);
      if (version !== projectStateVersion) return;
    } else if (details.Request?.Raw === undefined) {
      // Arrived from the stream, which sends no raw bytes: the draft is
      // seeded from the request as Marasi stored it, so read it first. If
      // another read for it is newer, the arrival that started it selects.
      await refreshDetails(launchId);
      if (version !== projectStateVersion) return;
      details = current.detailsById[launchId];
      if (details?.Request?.Raw === undefined) return;
    }
    const sent = sentRequest(launchId, details);
    if (!awaitingEntry.delete(launchId)) return;
    latestSeed.delete(launchpadId);
    update((state) => selectLaunched(state, launchpadId, launchId, sent, awaiting));
  }

  // The request an entry sent, { raw, base64 }, from its details `row`. A
  // launch from this store whose request Marasi has not stored yet sent the
  // draft it launched.
  const sentRequest = (entryId, row) =>
    row?.Request?.Raw !== undefined
      ? { raw: row.Request.Raw, base64: row.Request.StoredBase64 }
      : { raw: awaitingEntry.get(entryId)?.raw ?? "", base64: awaitingEntry.get(entryId)?.base64 };

  // Replaces the pending launches with Marasi's list. A launch this store
  // still thinks pending but Marasi no longer lists ended unseen; read it.
  async function loadPendingLaunches() {
    const version = projectStateVersion;
    const pending = await api.pendingLaunches();
    if (version !== projectStateVersion) return;
    const listed = new Set(pending.map((launch) => launch.ID));
    const stale = Object.values(current.launchesById).filter(
      (launch) => launch.Status === "pending" && !listed.has(launch.ID),
    );
    update((state) => pending.reduce(recordLaunch, state));
    const settled = await Promise.all(
      stale.map((launch) => api.getLaunch(launch.ID).catch(() => null)),
    );
    if (version !== projectStateVersion) return;
    // One Marasi no longer knows is forgotten, so its Cancel does not stick.
    update((state) =>
      stale.reduce(
        (next, launch, index) =>
          settled[index]
            ? recordLaunch(next, settled[index])
            : { ...next, launchesById: without(next.launchesById, launch.ID) },
        state,
      ),
    );
  }

  // Lists the launch connections, and learns whether this Marasi has them. A
  // failure that doesn't say leaves what was known. One held as open that
  // isn't listed closed unseen, or opened since: read it.
  async function loadLaunchConnections() {
    const version = projectStateVersion;
    let listed;
    try {
      listed = await api.launchConnections();
    } catch (err) {
      if (!isSuperseded(err)) console.error("Listing the launch connections failed:", err);
      return;
    }
    if (version !== projectStateVersion) return;
    const found = listed !== null;
    const ids = new Set(listed?.map((connection) => connection.ID));
    const missing = current.connections.filter((connection) => isOpen(connection) && !ids.has(connection.ID));
    update((state) => {
      const next = (listed ?? []).filter(({ ID }) => !goneConnections.has(ID)).reduce(putConnection, state);
      return state.launchConnections === found ? next : onAdvancedShown(takeConnections({ ...next, launchConnections: found }));
    });
    await Promise.all(missing.map(({ ID }) => readConnection(ID)));
  }

  // Connections that must not come back into the list: removed ones, and any
  // that closed before it had them. A list on its way may still hold them.
  const goneConnections = new Set();
  // Events of connections not listed yet that came while one was opening, by
  // id. Marasi can announce that one, and its close, in either order and
  // before its answer, which alone says which it is.
  const earlyConnections = new Map();
  function onLaunchConnection(connection) {
    if (goneConnections.has(connection.ID)) return;
    if (current.connecting.length && !findConnection(current, connection.ID)) {
      // One that closed never opens again.
      if (earlyConnections.get(connection.ID)?.State !== "closed") earlyConnections.set(connection.ID, connection);
      return;
    }
    update((state) => announceConnection(state, connection));
  }
  function announceConnection(state, connection) {
    if (isOpen(connection) || findConnection(state, connection.ID)) return putConnection(state, connection);
    goneConnections.add(connection.ID);
    return state;
  }

  // Marks connection `id` as Marasi has it: closed when it no longer knows it.
  function settleConnection(id, connection) {
    const known = findConnection(current, id);
    if (known) update((state) => putConnection(state, connection ?? { ...known, State: "closed" }));
  }
  async function readConnection(id) {
    const version = projectStateVersion;
    try {
      const connection = await api.getConnection(id);
      if (version === projectStateVersion) settleConnection(id, connection);
    } catch (err) {
      if (!isSuperseded(err)) console.error("Reading a launch connection failed:", err);
    }
  }

  // Runs `call` on the service in use now. Undefined, failed or not, once the
  // project or the service has changed: the answer is no longer for this list.
  async function whileHere(call) {
    const version = projectStateVersion;
    try {
      const answer = await call({ link: api.bind?.() });
      return version === projectStateVersion ? answer : undefined;
    } catch (err) {
      if (!isSuperseded(err) && version === projectStateVersion) throw err;
    }
  }

  // Opens a connection with `body` for `key` (state.connecting), and puts it
  // in the state with `place`. Undefined when one is already opening for it,
  // or the project or service changed meanwhile.
  async function openConnection(key, body, place) {
    if (current.connecting.includes(key)) return;
    const version = projectStateVersion;
    update((state) => ({ ...state, connecting: [...state.connecting, key] }));
    let connection;
    try {
      connection = await whileHere((options) => api.openConnection(body, options));
      return connection;
    } finally {
      if (version === projectStateVersion) update((state) => opened(state, key, connection, place));
    }
  }
  // The state once the opening for `key` ended, with `connection` or
  // without. What the stream said of it first counts, and the rest of that is
  // listed once nothing else is opening.
  function opened(state, key, connection, place) {
    let next = { ...state, connecting: state.connecting.filter((item) => item !== key) };
    if (connection) {
      next = place(next, earlyConnections.get(connection.ID) ?? connection);
      earlyConnections.delete(connection.ID);
    }
    if (next.connecting.length) return next;
    next = [...earlyConnections.values()].reduce(announceConnection, next);
    earlyConnections.clear();
    return next;
  }

  // Opens a connection to where the launchpad's draft would go, and uses it.
  // A draft that goes elsewhere by the time it is open is left alone.
  async function connect(launchpadId) {
    const bodyNow = () => {
      const draft = current.draftsByLaunchpad[launchpadId];
      if (!draft || draft.send?.connectionId || connectProblemOf(current, launchpadId)) return null;
      return connectBody({ ...draft, raw: sentText(draft) });
    };
    const problem = connectProblemOf(current, launchpadId);
    if (problem) throw new Error(problem.text);
    const body = bodyNow();
    if (!body) return;
    const connection = await openConnection(launchpadId, { ...body, name: freeName(addressText(body), current.connections) }, putConnection);
    if (connection && JSON.stringify(bodyNow()) === JSON.stringify(body)) setSend(launchpadId, { connectionId: connection.ID });
  }

  // Opens closed connection `id`'s target again, with the same settings and
  // name. The new one takes its place in the list and its launchpads.
  async function reconnect(id) {
    const old = findConnection(current, id);
    if (!old || isOpen(old)) return;
    await openConnection(id, reopenBody(old), (state, connection) => {
      goneConnections.add(id);
      return replaceConnection(state, id, connection);
    });
  }

  // Closes connection `id`. It stays in the list as closed, and so do the
  // launchpads on it, as after any other close.
  async function disconnect(id) {
    const connection = await whileHere((options) => api.closeConnection(id, options));
    if (connection !== undefined) settleConnection(id, connection);
  }

  // Takes a closed connection out of the list. Launchpads on it open a new
  // connection for each launch again.
  function removeConnection(id) {
    const connection = findConnection(current, id);
    if (!connection || isOpen(connection)) return;
    goneConnections.add(id);
    update((state) => moveConnection({ ...state, connections: state.connections.filter((item) => item.ID !== id) }, id, null));
  }

  // Pairs being read for the first time: how many reads of each are running.
  const firstReads = new Map();
  async function ensureDetails(id) {
    if (!id || current.detailsById[id]) return current.detailsById[id];
    const version = projectStateVersion;
    firstReads.set(id, (firstReads.get(id) ?? 0) + 1);
    let row;
    try {
      row = await api.getRawDetails(id);
    } finally {
      const left = firstReads.get(id) - 1;
      left ? firstReads.set(id, left) : firstReads.delete(id);
    }
    if (version !== projectStateVersion || !row) return row;
    // Its response arrived meanwhile, and the read that started is newer.
    if (current.detailsById[id]) return current.detailsById[id];
    update((state) => ({
      ...state,
      detailsById: { ...state.detailsById, [id]: row },
    }));
    return row;
  }

  // Rereads a loaded pair's details. Only the latest read for an id is kept,
  // so a request's read finishing after its response's can't undo it.
  // A pair whose response was announced is read until it has it: one with an
  // announced response in its details, or `answered`.
  const detailReads = new Map();
  function refreshDetails(id, { answered = false } = {}) {
    const version = projectStateVersion;
    const read = {};
    detailReads.set(id, read);
    const isLatest = () => version === projectStateVersion && detailReads.get(id) === read;
    const link = api.bind?.();
    const get = () => api.getRawDetails(id, { link });
    const run = async () => {
      try {
        const row = await (answered || current.detailsById[id]?.Response ? readAnswered(get, isLatest) : get());
        if (!isLatest() || !row) return;
        update((state) => ({
          ...state,
          detailsById: { ...state.detailsById, [id]: row },
        }));
      } catch (err) {
        if (!isSuperseded(err)) throw err;
      } finally {
        if (detailReads.get(id) === read) detailReads.delete(id);
      }
    };
    return (read.done = run());
  }

  // A pair's details with its request's text. The stream announces a request
  // without it, so one that has just arrived is still being read.
  async function detailsWithRequest(id) {
    const version = projectStateVersion;
    const row = await ensureDetails(id);
    if (!row || row.Request?.Raw !== undefined || awaitingEntry.has(id)) return row;
    if (!detailReads.has(id)) await refreshDetails(id);
    while (version === projectStateVersion && detailReads.has(id)) await detailReads.get(id).done;
    return current.detailsById[id];
  }

  async function loadEntries(launchpadId) {
    const version = projectStateVersion;
    const entries = await api.getEntries(launchpadId);
    if (version !== projectStateVersion) return [];
    update((state) => {
      const launchpad = state.launchpads.find((item) => item.ID === launchpadId);
      const summary = summaryOfEntries(entries);
      if (!Array.isArray(launchpad?.Hosts)) delete summary.Hosts;
      return {
        ...state,
        launchpads: updateSummary(state.launchpads, launchpadId, summary),
        entriesByLaunchpad: { ...state.entriesByLaunchpad, [launchpadId]: entries },
      };
    });
    return entries;
  }

  // Each launchpad's newest seedDraft: an older one that finishes later is dropped.
  const latestSeed = new Map();

  // Selects the entry and replaces the launchpad's draft with its request.
  // With Advanced on, the new draft takes how the entry was sent, unless it
  // is the one before's entry again. Otherwise it keeps `previous`'s HTTPS
  // choice and send settings, the launchpad's own draft's by default.
  async function seedDraft(launchpadId, entryId, previous = current.draftsByLaunchpad[launchpadId]) {
    const version = projectStateVersion;
    const seed = {};
    latestSeed.set(launchpadId, seed);
    const row = await detailsWithRequest(entryId);
    // Another entry was chosen while this one's request was read.
    if (version !== projectStateVersion || latestSeed.get(launchpadId) !== seed) return;
    latestSeed.delete(launchpadId);
    update((state) =>
      withDraft(state, launchpadId, entryId, takeSent(state, seededDraft(state, sentRequest(entryId, row), entryId, previous))),
    );
  }

  // Opens the launchpad without seeding: its unseen arrivals count as seen.
  function openLaunchpad(launchpadId) {
    update((state) => ({
      ...state,
      selectedLaunchpadId: launchpadId,
      compare: null,
      unseenByLaunchpad: launchpadId
        ? { ...state.unseenByLaunchpad, [launchpadId]: 0 }
        : state.unseenByLaunchpad,
    }));
  }

  async function selectLaunchpad(launchpadId) {
    openLaunchpad(launchpadId);
    if (!launchpadId) return;
    const version = projectStateVersion;
    const entries =
      current.entriesByLaunchpad[launchpadId] ?? (await loadEntries(launchpadId));
    if (version !== projectStateVersion) return;
    // A draft survives launchpad switches; only a missing one is seeded.
    if (current.draftsByLaunchpad[launchpadId]) return;
    await seedFromLast(launchpadId, entries);
  }

  // Seeds the launchpad's draft from its last entry, or a blank one with no
  // entry selected when it has none. `previous` is seedDraft's.
  async function seedFromLast(launchpadId, entries, previous = current.draftsByLaunchpad[launchpadId]) {
    if (entries.length > 0) {
      await seedDraft(launchpadId, entries[entries.length - 1].ID, previous);
      return;
    }
    update((state) => ({
      ...state,
      selectedEntryByLaunchpad: without(state.selectedEntryByLaunchpad, launchpadId),
      draftsByLaunchpad: {
        ...state.draftsByLaunchpad,
        [launchpadId]: seededDraft(state, { raw: BLANK_REQUEST }, null, previous),
      },
    }));
  }

  // Returns { needsConfirm: true } instead of replacing a dirty draft.
  // Re-selecting the entry a dirty draft came from keeps the draft.
  async function selectEntry(launchpadId, entryId, { force = false } = {}) {
    const draft = current.draftsByLaunchpad[launchpadId];
    const dirty = isDraftDirty(current, launchpadId);
    const sameEntry = draft?.seededFrom === entryId;
    if (!force && !sameEntry && dirty) {
      return { needsConfirm: true };
    }
    if (current.selectedLaunchpadId !== launchpadId) {
      openLaunchpad(launchpadId);
      if (!current.entriesByLaunchpad[launchpadId]) await loadEntries(launchpadId);
    }
    if (sameEntry && dirty) {
      update((state) => ({
        ...state,
        selectedEntryByLaunchpad: {
          ...state.selectedEntryByLaunchpad,
          [launchpadId]: entryId,
        },
      }));
    } else {
      await seedDraft(launchpadId, entryId);
    }
    // A click selects just this entry.
    updateEntrySelection(() => selecting.selectOnly(launchpadId, entryId));
    return { needsConfirm: false };
  }

  function updateEntrySelection(fn) {
    update((state) => ({ ...state, entrySelection: fn(state.entrySelection, state) }));
  }

  function updateDraftFields(launchpadId, fields) {
    update((state) => {
      const draft = state.draftsByLaunchpad[launchpadId];
      if (!draft) return state;
      return {
        ...state,
        draftsByLaunchpad: {
          ...state.draftsByLaunchpad,
          [launchpadId]: { ...draft, ...fields },
        },
      };
    });
  }

  // Sets some of the draft's send settings, with draft `fields` in one change.
  function setSend(launchpadId, settings, fields = {}) {
    updateDraftFields(launchpadId, { ...fields, send: { ...sendOf(current, launchpadId), ...settings } });
  }

  // Opens the draft as `view`: "http", "raw" or "hex". The draft stays as it
  // is. Returns null, or why it stays in Hex instead.
  function setView(launchpadId, view) {
    const draft = current.draftsByLaunchpad[launchpadId];
    if (!draft) return null;
    const raw = view !== "http";
    if (view === "hex") {
      setSend(launchpadId, { raw }, draft.hex ? {} : { hex: hexOfBytes(encodeBase64Text(draft.raw)) });
      return null;
    }
    const kept = hexKeeps(draft.hex);
    if (kept) return kept;
    setSend(launchpadId, { raw }, draft.hex ? { hex: null } : {});
    return null;
  }

  // Turns Advanced on or off, for every launchpad and after a restart.
  // Returns null, or why it stays on (advancedKept).
  function setAdvanced(on) {
    const kept = on ? null : advancedKept(current);
    if (!kept) advanced.set(on);
    return kept;
  }

  function updateCompare(fields) {
    update((state) =>
      state.compare
        ? { ...state, compare: { ...state.compare, ...fields } }
        : state,
    );
  }

  // Loads the launchpad list. Drafts, entries and selection of launchpads
  // that still exist are kept, so the page can call this on every visit.
  // `prefer` opens that launchpad instead of the current one, if it exists.
  // The pending launches and the launch connections are read alongside: they
  // don't need the list.
  async function populate(prefer = null, { ifNeeded = false } = {}) {
    if (ifNeeded && !prefer && populatedVersion === projectStateVersion) return;
    await Promise.all([populateList(prefer), loadPendingLaunches(), loadLaunchConnections()]);
  }

  // Reads the launchpad list and opens the preferred or current launchpad.
  async function populateList(prefer) {
    const version = projectStateVersion;
    const launchpads = await api.getLaunchpads();
    if (version !== projectStateVersion) return;
    populatedVersion = version;
    update((state) => {
      const ids = new Set(launchpads.map((launchpad) => launchpad.ID));
      const keep = (map) =>
        Object.fromEntries(Object.entries(map).filter(([id]) => ids.has(id)));
      // Fresh summaries; the newest live arrival stays known for its response.
      const newest = Object.fromEntries(
        state.launchpads.map((launchpad) => [launchpad.ID, launchpad.NewestEntryID]),
      );
      return {
        ...state,
        launchpads: launchpads.map((launchpad) =>
          newest[launchpad.ID] ? { ...launchpad, NewestEntryID: newest[launchpad.ID] } : launchpad,
        ),
        ...mapPerLaunchpad(state, keep),
        compare: ids.has(state.compare?.launchpadId) ? state.compare : null,
        entrySelection: ids.has(state.entrySelection.launchpadId)
          ? state.entrySelection
          : selecting.NO_ENTRY_SELECTION,
      };
    });
    const exists = (id) => launchpads.some((launchpad) => launchpad.ID === id);
    const selected = [prefer, current.selectedLaunchpadId].find(exists) ?? launchpads[0]?.ID ?? null;
    await selectLaunchpad(selected);
  }

  // After a reconnect to the same project: rereads the launchpads, every
  // loaded entry list, the pending launches and any loaded pair still
  // waiting for its response, in place. Drafts, the open launchpad, the
  // Entry selection, the search and Compare stay as they are. A launch of
  // this store's whose entry arrived meanwhile is selected as usual.
  async function resync() {
    const version = projectStateVersion;
    await populate();
    if (version !== projectStateVersion) return;
    const unanswered = Object.entries(current.detailsById)
      .filter(([, details]) => !details?.Response)
      .map(([id]) => id);
    await Promise.all([
      ...Object.keys(current.entriesByLaunchpad).map((id) => loadEntries(id)),
      ...unanswered.map((id) => refreshDetails(id)),
    ]);
    if (version !== projectStateVersion) return;
    for (const id of [...awaitingEntry.keys()]) await selectArrivedLaunch(id);
  }

  // Jump to Launchpad: refreshes the list, opens `launchpadId` and selects
  // its newest entry, which may have been linked since its entries loaded.
  // `found` is false for an unknown id; the selection is then as populate
  // left it. `needsConfirm` is selectEntry's dirty-draft guard.
  async function jumpTo(launchpadId) {
    await populate(launchpadId);
    if (!launchpadId || current.selectedLaunchpadId !== launchpadId) {
      return { found: false, entryId: null, needsConfirm: false };
    }
    const entryId = (await loadEntries(launchpadId)).at(-1)?.ID ?? null;
    if (!entryId) return { found: true, entryId, needsConfirm: false };
    const { needsConfirm } = await selectEntry(launchpadId, entryId);
    return { found: true, entryId, needsConfirm };
  }

  // The draft follows its entry: the source's draft, dirty or not, replaces
  // the target's, and the source starts a fresh one from what it has left,
  // over the same scheme but without the send settings, which left with the
  // draft. The workspace follows the draft: an open source opens the target.
  async function carryDraft(sourceId, targetId) {
    if (current.selectedLaunchpadId === sourceId) openLaunchpad(targetId);
    const draft = current.draftsByLaunchpad[sourceId];
    update((state) => ({
      ...state,
      selectedEntryByLaunchpad: {
        ...without(state.selectedEntryByLaunchpad, sourceId),
        [targetId]: draft.seededFrom,
      },
      draftsByLaunchpad: {
        ...without(state.draftsByLaunchpad, sourceId),
        [targetId]: draft,
      },
    }));
    await seedFromLast(sourceId, current.entriesByLaunchpad[sourceId] || [], { useHttps: draft.useHttps });
  }

  // Move: takes `ids` (in entry order) out of `sourceId` and puts them
  // before `before` in `targetId`, at the end when `before` is null; the
  // target may be the source. Marasi moves all or none. Both launchpads are
  // reloaded either way, and after a move the Entry selection is the moved
  // entries. Returns { moved, refused }: the moved ids in entry order, or
  // why Marasi refused (its view was stale). Other failures throw.
  // The draft follows its entry (carryDraft). When that would replace a
  // dirty target draft, it returns { needsConfirm: true } without moving
  // unless `force` is set.
  async function moveEntries({ sourceId, targetId, ids, before = null }, { force = false } = {}) {
    if (sourceId === targetId && leavesOrder(entryIdsOf(current, sourceId), ids, before)) {
      return { moved: ids, refused: null };
    }
    const draft = current.draftsByLaunchpad[sourceId];
    const followsDraft = sourceId !== targetId && Boolean(draft?.seededFrom) && ids.includes(draft.seededFrom);
    if (followsDraft && !force && isDraftDirty(current, targetId)) {
      return { moved: null, refused: null, needsConfirm: true };
    }
    const version = projectStateVersion;
    const reload = () =>
      Promise.all([...new Set([sourceId, targetId])].map((id) => loadEntries(id)));
    let moved;
    try {
      moved = await api.moveEntries(sourceId, targetId, ids, before ?? "");
    } catch (err) {
      const nameOf = (id) => current.launchpads.find((launchpad) => launchpad.ID === id)?.Name ?? "";
      const refused = marasiMoveRefusal(err, { sourceName: nameOf(sourceId), targetName: nameOf(targetId) });
      if (!refused) throw err;
      await Promise.all([reload(), loadPendingLaunches()]);
      return { moved: null, refused };
    }
    if (version !== projectStateVersion) return { moved, refused: null };
    await reload();
    if (version !== projectStateVersion) return { moved, refused: null };
    if (followsDraft) await carryDraft(sourceId, targetId);
    updateEntrySelection((selection) => ({
      launchpadId: targetId,
      ids: moved,
      anchor: moved.includes(selection.anchor) ? selection.anchor : moved[0] ?? null,
    }));
    return { moved, refused: null };
  }

  // Drops a deleted launchpad from the state, and opens a neighbour when it
  // was the open one.
  // `orphan` is kept in orphanedDrafts in the same change.
  async function forgetLaunchpad(id, orphan = null) {
    const index = current.launchpads.findIndex((launchpad) => launchpad.ID === id);
    update((state) => ({
      ...state,
      orphanedDrafts: orphan ? [...state.orphanedDrafts, orphan] : state.orphanedDrafts,
      launchpads: state.launchpads.filter((launchpad) => launchpad.ID !== id),
      ...mapPerLaunchpad(state, (map) => without(map, id)),
      compare: state.compare?.launchpadId === id ? null : state.compare,
      entrySelection:
        state.entrySelection.launchpadId === id ? selecting.NO_ENTRY_SELECTION : state.entrySelection,
    }));
    if (current.selectedLaunchpadId !== id) return;
    const neighbour =
      current.launchpads[Math.min(index, current.launchpads.length - 1)];
    await selectLaunchpad(neighbour?.ID ?? null);
  }

  // Another client's entry changes, read once their burst settles: the
  // loaded entry lists of the launchpads named (every loaded one for
  // `null`), and the list's summaries for launchpads not loaded. Drafts
  // stay; entries that left drop out of the Entry selection.
  let changedTimer = null;
  let changedIds = new Set();
  let changedAll = false;
  const inflight = new Set();
  function onEntriesChanged(ids) {
    if (ids == null) changedAll = true;
    else for (const id of ids) if (id) changedIds.add(String(id));
    clearTimeout(changedTimer);
    changedTimer = setTimeout(() => {
      changedTimer = null;
      const work = readChanged().catch((err) => console.error("Reading changed launchpads failed:", err));
      inflight.add(work);
      work.finally(() => inflight.delete(work));
    }, LAUNCHPAD_SETTLE_MS);
  }
  async function readChanged() {
    const all = changedAll;
    const named = [...changedIds];
    changedAll = false;
    changedIds = new Set();
    const loaded = (id) => Boolean(current.entriesByLaunchpad[id]);
    const known = (id) => current.launchpads.some((launchpad) => launchpad.ID === id);
    const reads = all ? Object.keys(current.entriesByLaunchpad) : named.filter(loaded);
    const summaries = all || named.some((id) => known(id) && !loaded(id));
    const version = projectStateVersion;
    await Promise.all([...reads.map((id) => loadEntries(id)), summaries ? readSummaries() : null]);
    if (version !== projectStateVersion) return;
    updateEntrySelection((selection) => {
      if (!selection.launchpadId) return selection;
      const present = new Set(entryIdsOf(current, selection.launchpadId));
      const ids = selection.ids.filter((id) => present.has(id));
      if (ids.length === selection.ids.length) return selection;
      if (!ids.length) return selecting.NO_ENTRY_SELECTION;
      return { ...selection, ids, anchor: ids.includes(selection.anchor) ? selection.anchor : ids[0] };
    });
  }
  // Reads the list's EntryCount and LastStatusCode for launchpads whose
  // entries aren't loaded (a loaded list keeps its own).
  async function readSummaries() {
    const version = projectStateVersion;
    const launchpads = await api.getLaunchpads();
    if (version !== projectStateVersion) return;
    const byId = new Map(launchpads.map((launchpad) => [launchpad.ID, launchpad]));
    update((state) => ({
      ...state,
      launchpads: state.launchpads.map((launchpad) => {
        const fresh = byId.get(launchpad.ID);
        if (!fresh || state.entriesByLaunchpad[launchpad.ID]) return launchpad;
        return {
          ...launchpad,
          EntryCount: fresh.EntryCount,
          LastStatusCode: fresh.LastStatusCode,
          ...(fresh.Hosts !== undefined ? { Hosts: fresh.Hosts } : {}),
        };
      }),
    }));
  }

  // Adds a launchpad the service announced, once.
  function addLaunchpad({ ID, Name, Description = "" }) {
    update((state) =>
      state.launchpads.some((launchpad) => launchpad.ID === ID)
        ? state
        : {
            ...state,
            launchpads: [
              ...state.launchpads,
              {
                ID,
                Name,
                Description,
                EntryCount: 0,
                LastStatusCode: null,
                Hosts: launchpadHostsSupported(state) ? [] : null,
              },
            ],
            entriesByLaunchpad: { ...state.entriesByLaunchpad, [ID]: state.entriesByLaunchpad[ID] ?? [] },
          },
    );
  }

  async function createLaunchpad({ name, description = "" }) {
    const id = await api.createLaunchpad(name, description);
    addLaunchpad({ ID: id, Name: name, Description: description });
    await selectLaunchpad(id);
    return id;
  }

  // The same pair in another launchpad keeps its own name there.
  function onEntryRenamed({ LaunchpadID, ID, Name }) {
    const entries = current.entriesByLaunchpad[LaunchpadID];
    if (!entries) return;
    update((state) => ({
      ...state,
      entriesByLaunchpad: { ...state.entriesByLaunchpad, ...patchEntries({ [LaunchpadID]: entries }, ID, { Name }) },
    }));
  }

  async function updateLaunchpad(id, { name, description = "" }) {
    await api.updateLaunchpad(id, name, description);
    update((state) => ({
      ...state,
      launchpads: updateSummary(state.launchpads, id, { Name: name, Description: description }),
    }));
  }

  return {
    subscribe,
    clear: () => {
      awaitingEntry.clear();
      deletingIds.clear();
      goneConnections.clear();
      earlyConnections.clear();
      clearTimeout(changedTimer);
      changedTimer = null;
      changedIds = new Set();
      changedAll = false;
      clearTimeout(searchTimer);
      searchTimer = null;
      abortSearch();
      searchSeq += 1;
      set({ ...initialState(++projectStateVersion), advanced: current.advanced });
    },
    populate,
    resync,
    jumpTo,
    loadEntries,
    ensureDetails,
    selectLaunchpad,
    selectEntry,

    // Entry selection beyond a plain click (selectEntry). None of these
    // reseeds a draft or changes the open launchpad.
    // Just this entry, as when a drag starts on an unselected one.
    selectOnlyEntry: (launchpadId, entryId) =>
      updateEntrySelection(() => selecting.selectOnly(launchpadId, entryId)),
    toggleEntry: (launchpadId, entryId) =>
      updateEntrySelection((selection) => selecting.toggle(selection, launchpadId, entryId)),
    // `order` is the entry ids the tree shows, for a range under Group by
    // status or a search; the launchpad's entry order otherwise.
    extendEntrySelection: (launchpadId, entryId, order = null) =>
      updateEntrySelection((selection, state) =>
        selecting.extend(selection, launchpadId, entryId, order ?? entryIdsOf(state, launchpadId)),
      ),
    // Every entry, including those behind "Show more".
    selectAllEntries: (launchpadId) =>
      updateEntrySelection((selection, state) =>
        selecting.selectAll(selection, launchpadId, entryIdsOf(state, launchpadId)),
      ),
    collapseEntrySelection: () => updateEntrySelection(selecting.collapse),

    // Remove from launchpad: unlinks the entries; their pairs stay in the
    // project. The launchpad reloads, refused or not: a refusal means this
    // view was stale, and one for a pending launch also reads the pending
    // launches, so the menu shows them launching. Removing the entry the
    // draft was seeded from, or the selected one, reseeds the draft as a
    // move does; when that would replace a dirty draft, it returns
    // { needsConfirm: true } without removing unless `force` is set.
    // Returns { removed, needsConfirm }: how many Marasi removed. The error
    // goes on.
    removeEntries: async (launchpadId, ids, { force = false } = {}) => {
      const removed = new Set(ids);
      const reseeds = () =>
        removed.has(current.draftsByLaunchpad[launchpadId]?.seededFrom) ||
        removed.has(current.selectedEntryByLaunchpad[launchpadId]);
      if (!force && reseeds() && isDraftDirty(current, launchpadId)) {
        return { removed: 0, needsConfirm: true };
      }
      const version = projectStateVersion;
      let count;
      try {
        count = await api.unlinkEntries(launchpadId, ids);
      } catch (err) {
        await Promise.all([loadEntries(launchpadId), pendingLaunchIDs(err) ? loadPendingLaunches() : null]);
        throw err;
      }
      const entries = await loadEntries(launchpadId);
      if (version !== projectStateVersion) return { removed: count, needsConfirm: false };
      updateEntrySelection(() => selecting.NO_ENTRY_SELECTION);
      if (reseeds()) await seedFromLast(launchpadId, entries);
      return { removed: count, needsConfirm: false };
    },

    // Links or unlinks the entries' pairs and a finding or test case: `kind`
    // is "finding" or "test_case", `recordId` the record's ID. The
    // launchpads don't change. Returns how many pairs Marasi changed; the
    // error goes on.
    linkEntriesToRecord: (ids, kind, recordId) => api.linkEntriesToRecord({ ids }, { Kind: kind, ID: recordId }),
    unlinkEntriesFromRecord: (ids, kind, recordId) => api.unlinkEntriesFromRecord({ ids }, { Kind: kind, ID: recordId }),

    // Drag and drop and the entry menu both move through this.
    moveEntries,

    updateDraft: (launchpadId, raw) => {
      const draft = current.draftsByLaunchpad[launchpadId];
      const view = viewOf(current, launchpadId);
      // In Hex the bytes are the draft: a late change of the hidden text isn't.
      if (!draft || draft.raw === raw || view === "hex") return;
      const fields = { raw };
      if (view === "raw") fields.exact = true;
      if (draft.hex) fields.hex = null;
      updateDraftFields(launchpadId, fields);
      update((state) => openInHex(state, launchpadId));
    },
    // Takes what the Hex pane holds, whole hex or not. Returns the text to
    // put in the text editor as an edit, or null: it is the same, the bytes
    // aren't text, or the editor had no text yet that stood for the draft's
    // bytes, and loads this one.
    updateHex: (launchpadId, typed) => {
      const draft = current.draftsByLaunchpad[launchpadId];
      if (!draft?.hex) return null;
      const hex = hexOfTyped(typed);
      if (hex.base64 === draft.hex.base64 && hex.typed === draft.hex.typed) return null;
      const raw = hex.isText ? decodeBase64Text(hex.base64) : draft.raw;
      const stood = draft.hex.isText || seedIsText(current, draft) || draft.raw !== seededRaw(current, launchpadId);
      updateDraftFields(launchpadId, { raw, hex, exact: true });
      return stood && raw !== draft.raw ? raw : null;
    },
    // Back to the entry's request, its exact bytes in Raw and Hex.
    revertDraft: (launchpadId) => {
      const draft = current.draftsByLaunchpad[launchpadId];
      if (!draft) return;
      const { hex = null, send } = seededDraft(
        current,
        { raw: seededRaw(current, launchpadId), base64: seededBase64(current, draft) },
        draft.seededFrom,
        draft,
      );
      const inHex = hex || draft.hex ? { hex, send } : {};
      updateDraftFields(launchpadId, { raw: seededRaw(current, launchpadId), exact: false, ...inHex });
    },
    // A connection's TLS was settled when it opened.
    setUseHttps: (launchpadId, useHttps) => {
      if (!connectionOf(current, launchpadId)) updateDraftFields(launchpadId, { useHttps });
    },

    setAdvanced,
    /** Sets how the launchpad's selected entry was sent again, the draft's text and bytes as they are, and turns Advanced on. */
    useSent: (launchpadId) => {
      const how = sentOf(current, launchpadId);
      const draft = current.draftsByLaunchpad[launchpadId];
      if (!draft || !how || current.launchConnections === false) return;
      updateDraftFields(launchpadId, { ...withSent(current, draft, how), tookFrom: draft.seededFrom });
      advanced.set(true);
    },
    setSend,
    setView,
    /** Switches the draft between HTTP and Raw, and turns Advanced on. Returns what `setView` does. */
    toggleRaw: (launchpadId) => {
      const view = viewOf(current, launchpadId) === "http" ? "raw" : "http";
      advanced.set(true);
      return setView(launchpadId, view);
    },

    // Launch connections (marasi docs/adr/2026-12-24-launch-connections-are-explicit-global-handles-that-fail-closed.md).
    connect,
    reconnect,
    disconnect,
    removeConnection,
    /** Sends the launchpad's launches over connection `id`, or over a new one each for null. */
    useConnection: (launchpadId, id) => setSend(launchpadId, { connectionId: id }),
    /** launch.connection.opened and launch.connection.closed, from any client. */
    onLaunchConnection,

    // The target as typed. A URL is taken apart: its host and port stay in
    // the field and its scheme sets HTTPS. Returns what the field holds.
    setTarget: (launchpadId, text) => {
      const parsed = parseTarget(text);
      if (parsed === null || parsed.tls === null) {
        setSend(launchpadId, { target: text });
        return text;
      }
      const target = targetText(parsed);
      setSend(launchpadId, { target }, { useHttps: parsed.tls });
      return target;
    },

    // Launches are tracked (marasi docs/adr/2026-10-13-launches-are-tracked-and-cancellable.md):
    // Marasi returns the launch id, which is the new entry's UUID, or throws
    // when the launch could not start. The launch stays pending until
    // onLaunchFinished; its entry is selected when it arrives. Returns the
    // launch id.
    // A draft seeded from a streamed request that was still streaming reads
    // it again first: still streaming refuses with stream_request_open;
    // ended, an unedited draft takes the request Marasi joined. The send
    // settings and HTTPS are those of the press; ones that can't be sent
    // throw their problem's text.
    launch: async (launchpadId) => {
      let draft = current.draftsByLaunchpad[launchpadId];
      if (!draft) return null;
      const version = projectStateVersion;
      const source = draft.seededFrom;
      const edited = isDraftDirty(current, launchpadId);
      const problem = sendProblemOf(current, launchpadId);
      if (problem) throw new Error(problem.text);
      const { useHttps } = draft;
      const send = advancedShown(current) ? sendOf(current, launchpadId) : null;
      if (source && current.detailsById[source]?.RequestStreaming) {
        await refreshDetails(source);
        if (version !== projectStateVersion) return null;
        const details = current.detailsById[source];
        if (details?.RequestStreaming) throw streamRequestOpenError(source);
        // An edited draft launches as it was when Launch was pressed.
        if (!edited) {
          if (details?.Request) updateDraftFields(launchpadId, seededDraft(current, sentRequest(source, details), source, draft));
          draft = current.draftsByLaunchpad[launchpadId];
        }
        if (!current.draftsByLaunchpad[launchpadId]) return null;
      }
      // Hex launches its bytes. So does a plain launch of an unedited draft
      // whose request came as bytes (a joined streamed request): its text may
      // not carry them whole.
      const hexBytes = send?.raw ? draft.hex?.base64 : undefined;
      const bytes = send?.raw || edited ? hexBytes : current.detailsById[draft.seededFrom]?.Request?.RawBase64;
      const raw = send?.raw ? sentText(draft) : draft.raw;
      let id;
      try {
        id = await api.launch(raw, launchpadId, useHttps, bytes, send);
      } catch (err) {
        // The stream may not have said yet that the connection closed.
        if (send?.connectionId && version === projectStateVersion && ["connection_closed", "not_found"].includes(err?.code)) {
          await readConnection(send.connectionId);
        }
        throw err;
      }
      if (version !== projectStateVersion || !id) return id;
      update((state) =>
        recordLaunch(state, { ID: id, LaunchpadID: launchpadId, Status: "pending" }),
      );
      awaitingEntry.set(id, { launchpadId, raw: draft.raw, base64: draft.hex?.base64, advanced: send !== null });
      await selectArrivedLaunch(id);
      return id;
    },

    // Cancels the launchpad's pending launch. A launch that ended first comes
    // back in its final state, which is recorded like any other.
    cancelLaunch: async (launchpadId) => {
      const pending = pendingLaunchOf(current, launchpadId);
      if (!pending) return;
      const launch = await api.cancelLaunch(pending.ID);
      update((state) => recordLaunch(state, launch));
    },

    onLaunchStarted: (launch) => update((state) => recordLaunch(state, launch)),
    onLaunchFinished: async (launch) => {
      update((state) => recordLaunch(state, launch));
      await selectArrivedLaunch(launch?.ID);
      // A raw launch without a reply has no response event, and what the
      // origin chose is stored only as it ends. A read still running may be
      // too early for it, and doesn't say yet that the launch was raw.
      const id = launch?.ID;
      const details = current.detailsById[id];
      const reading = firstReads.has(id) || detailReads.has(id);
      if (!details?.Response && (reading || details?.Metadata?.raw)) await refreshDetails(id);
    },

    // Names and descriptions match locally at once; entries through Marasi.
    setSearch,

    createLaunchpad,

    updateLaunchpad,

    // The launchpad menu's Rename…: the name only, keeping the description.
    // A blank or unchanged name does nothing.
    renameLaunchpad: async (id, name) => {
      const launchpad = current.launchpads.find((l) => l.ID === id);
      const trimmed = name?.trim();
      if (!launchpad || !trimmed || trimmed === launchpad.Name) return;
      await updateLaunchpad(id, { name: trimmed, description: launchpad.Description ?? "" });
    },

    // Names an entry in this launchpad only, trimmed. A blank name clears it,
    // so the entry shows its path; one it already shows does nothing.
    renameEntry: async (launchpadId, entryId, name) => {
      const entry = current.entriesByLaunchpad[launchpadId]?.find((item) => item.ID === entryId);
      const trimmed = name.trim();
      if (!entry || trimmed === entryLabel(entry) || (!trimmed && !entry.Name)) return;
      const version = projectStateVersion;
      const Name = await api.renameEntry(launchpadId, entryId, trimmed);
      if (version === projectStateVersion) onEntryRenamed({ LaunchpadID: launchpadId, ID: entryId, Name });
    },

    // Deletes without asking: confirming a dirty draft is the page's job.
    // Marasi refuses while a launch from it is pending (marasi docs/adr/2026-10-18-a-pending-launchs-pair-stays-in-its-launchpad.md);
    // the store then learns that launch, so Delete shows it launching.
    deleteLaunchpad: async (id) => {
      deletingIds.add(id);
      try {
        await api.deleteLaunchpad(id);
      } catch (err) {
        deletingIds.delete(id);
        if (pendingLaunchIDs(err)) await loadPendingLaunches();
        throw err;
      }
      try {
        await forgetLaunchpad(id);
      } finally {
        deletingIds.delete(id);
      }
    },

    // Another client's launchpad changes, from the stream (launchpadStore.js).
    // launchpad.created: { ID, Name, Description }.
    onLaunchpadCreated: addLaunchpad,
    // launchpad.updated: a rename or new description.
    onLaunchpadUpdated: ({ ID, Name, Description = "" }) =>
      update((state) => ({
        ...state,
        launchpads: updateSummary(state.launchpads, ID, { Name, Description }),
      })),
    // launchpad.deleted: a dirty draft is kept in orphanedDrafts, which the
    // page offers to restore, so the researcher's work never goes with it.
    // If this app initiated the delete, discard the draft as confirmed instead
    // of treating our own SSE event (which can arrive before the HTTP answer)
    // as another client's delete.
    onLaunchpadDeleted: async ({ ID }) => {
      if (deletingIds.has(ID)) {
        await forgetLaunchpad(ID);
        return;
      }
      const launchpad = current.launchpads.find((item) => item.ID === ID);
      if (!launchpad) return;
      let orphan = null;
      if (isDraftDirty(current, ID)) {
        const { seededFrom, ...kept } = current.draftsByLaunchpad[ID];
        orphan = { launchpadId: ID, name: launchpad.Name, ...kept };
      }
      await forgetLaunchpad(ID, orphan);
    },
    // Links, unlinks, moves and bulk changes: the launchpad ids they touch,
    // or null for any (a delete or highlight can change any entry list).
    onEntriesChanged,
    // launchpad.entry_renamed: { LaunchpadID, ID, Name }.
    onEntryRenamed,
    // A kept draft goes into a new launchpad of the same name, opened.
    // Resolves to its id.
    restoreOrphanedDraft: async (launchpadId) => {
      const orphan = current.orphanedDrafts.find((item) => item.launchpadId === launchpadId);
      if (!orphan) return null;
      const id = await createLaunchpad({ name: orphan.name });
      // One change, so the unsaved count never dips.
      update((state) => ({
        ...state,
        orphanedDrafts: state.orphanedDrafts.filter((item) => item !== orphan),
        draftsByLaunchpad: {
          ...state.draftsByLaunchpad,
          [id]: { ...makeDraft(orphan.raw, null, orphan), ...(orphan.hex ? { hex: orphan.hex, exact: true } : {}) },
        },
      }));
      // Bytes that aren't text can only be read and sent with Advanced on.
      if (hexKeeps(orphan.hex)) advanced.set(true);
      return id;
    },
    discardOrphanedDraft: (launchpadId) =>
      update((state) => ({
        ...state,
        orphanedDrafts: state.orphanedDrafts.filter((item) => item.launchpadId !== launchpadId),
      })),
    /** Waits for the reads another client's changes started. */
    async settled() {
      while (inflight.size > 0) await Promise.allSettled([...inflight]);
    },

    // The stream's request and response events carry no raw bytes, so an
    // arrival without them reads its pair's details from Marasi. When a live
    // request lands in an unloaded launchpad that already tracks multiple
    // hosts, majority/tie-break order can flip, so schedule a summary refresh.
    onRequest: async (request) => {
      const before = current;
      const launchpadId = launchpadOfLaunch(before, request?.ID);
      const launchpad = launchpadId ? before.launchpads.find((item) => item.ID === launchpadId) : null;
      const needsHostRefresh =
        Boolean(launchpad) &&
        !before.entriesByLaunchpad[launchpadId] &&
        Array.isArray(launchpad.Hosts) &&
        launchpad.Hosts.length > 1 &&
        Boolean(normalizeHost(request?.Host));
      update((state) => arriveRequest(state, request));
      if (current !== before) {
        if (needsHostRefresh) onEntriesChanged([launchpadId]);
        if (request.Raw === undefined) await refreshDetails(request.ID);
      }
      await selectArrivedLaunch(request?.ID);
    },
    onResponse: async (response) => {
      if (firstReads.has(response?.ID)) {
        // Its first read may be too early to have the response.
        update((state) => ({ ...state, entriesByLaunchpad: answerEntries(state.entriesByLaunchpad, response) }));
        return refreshDetails(response.ID, { answered: true });
      }
      const before = current;
      update((state) => arriveResponse(state, response));
      if (current !== before && response.Raw === undefined) await refreshDetails(response.ID);
    },
    onStreamedPair: (event) => update((state) => patchStreamedPair(state, event)),

    // Compare starts from an entry of the open launchpad as A. `picking`
    // names the side the next entry click fills.
    startCompare: async (leftId) => {
      const launchpadId = current.selectedLaunchpadId;
      if (!launchpadId) return;
      await ensureDetails(leftId);
      update((state) => ({
        ...state,
        compare: { launchpadId, leftId, rightId: null, picking: "right" },
      }));
    },
    /** Compares as "http", "raw" or "hex", until Compare closes. */
    setCompareForm: (form) => updateCompare({ form }),
    pickCompareSide: (side) => updateCompare({ picking: side }),
    setCompareSide: async (side, entryId) => {
      await ensureDetails(entryId);
      updateCompare({
        [COMPARE_SIDES[side].key]: entryId,
        picking: null,
      });
    },
    swapCompare: () =>
      update((state) =>
        state.compare
          ? {
              ...state,
              compare: {
                ...state.compare,
                leftId: state.compare.rightId,
                rightId: state.compare.leftId,
              },
            }
          : state,
      ),
    closeCompare: () => update((state) => ({ ...state, compare: null })),
  };
}
