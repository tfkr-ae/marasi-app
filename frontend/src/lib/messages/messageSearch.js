// The Messages modal's search: an AIP-160 query over one connection's or
// streamed pair's messages, run by Marasi (GET /websocket/{id}/message?q= and
// GET /stream/{pair}/message?q=, marasi 5da6c4f). The kind's tab shows the
// matches in place of its messages while the search has text. Pure JS: the
// store takes its `search(text)` function, which answers
// { items, complete, capped } or throws.
import { writable } from "svelte/store";
import { formatCount, matchNoun } from "../ledger/counts.js";
import { isSuperseded } from "../service/errors.js";
import { queryErrorOf } from "../../stores/trafficApi.js";

/** The most matches a search reads before it stops, as the modal's Load more cap. */
export const SEARCH_CAP = 5000;

/** How long typing settles before a search runs. */
const SEARCH_DELAY_MS = 300;

/** How long live messages settle before a running search reads its matches again. */
const SEARCH_REFRESH_MS = 1000;

/**
 * Reads every page of a message search, up to SEARCH_CAP matches:
 * `page(cursor)` answers one list page ({ items, next_cursor, index }).
 * `complete` is false while Marasi's message index is still catching up, so
 * a miss isn't proof.
 */
export async function readMatches(page) {
  const items = [];
  let cursor;
  let complete = true;
  do {
    const answer = await page(cursor);
    items.push(...(answer.items ?? []));
    if (answer.index && answer.index.complete === false) complete = false;
    cursor = answer.next_cursor ?? undefined;
  } while (cursor && items.length < SEARCH_CAP);
  return { items: items.slice(0, SEARCH_CAP), complete, capped: Boolean(cursor) || items.length > SEARCH_CAP };
}

/** One search's state; `ran` is the text whose matches `items` holds. */
const idle = (text = "") => ({ text, ran: "", items: [], loading: false, error: null, complete: true, capped: false });

/**
 * A search box's store over `search(text)`. `set(text)` runs it once the
 * typing settles (at once with `{ now: true }`), `refresh()` reads the
 * matches again after live messages settle, and `clear()` empties it. A
 * later run supersedes an earlier one's answer. `error` is Marasi's
 * invalid_query refusal ({ Message, Position }), or { Message } for any
 * other failure.
 */
export function createMessageSearch(search, { delay = SEARCH_DELAY_MS, refreshDelay = SEARCH_REFRESH_MS } = {}) {
  const store = writable(idle());
  let state = idle();
  let timer = null;
  let run = 0;

  const put = (next) => {
    state = next;
    store.set(state);
  };

  async function start(query) {
    clearTimeout(timer);
    timer = null;
    const mine = ++run;
    put({ ...state, loading: true });
    try {
      const { items, complete, capped } = await search(query);
      if (mine !== run) return;
      put({ ...state, ran: query, items, complete, capped, loading: false, error: null });
    } catch (err) {
      if (mine !== run || isSuperseded(err)) return;
      const error = queryErrorOf(err) ?? { Message: err?.message || String(err), Position: 0 };
      put({ ...state, ran: query, items: [], complete: true, capped: false, loading: false, error });
    }
  }

  return {
    subscribe: store.subscribe,
    set(text, { now = false } = {}) {
      const trimmed = String(text ?? "").trim();
      clearTimeout(timer);
      if (!trimmed) {
        run++;
        put(idle(text));
        return;
      }
      put({ ...state, text });
      if (now) start(trimmed);
      else timer = setTimeout(() => start(trimmed), delay);
    },
    refresh() {
      if (!state.text.trim() || state.error || timer) return;
      timer = setTimeout(() => {
        timer = null;
        const current = state.text.trim();
        if (!current || state.error) return;
        start(current);
      }, refreshDelay);
    },
    clear() {
      clearTimeout(timer);
      timer = null;
      run++;
      put(idle());
    },
  };
}

/** The line under the search box: what the matches are, or why there are none. */
export function searchStatus(state) {
  if (!state?.text?.trim()) return "";
  if (state.error) {
    return state.error.Position ? `${state.error.Message} (at ${state.error.Position})` : state.error.Message;
  }
  if (!state.ran) return "Searching…";
  const count = state.items.length;
  let line = `${formatCount(count, state.capped)} ${matchNoun(count)}`;
  if (!state.complete) line += " · index catching up";
  return line;
}

/** The fields each kind's search can name (marasi db/message_query.go), for the box's tooltip. */
export const SEARCH_FIELDS = {
  websocket:
    'Bare text searches payloads and metadata. Fields: payload:"…", metadata:"…", metadata.<key>, ' +
    'direction = "client" or "server", opcode = "text" (or 1, "binary", "close", "ping", "pong"), ' +
    'frame_count, length, compressed, is_binary, created_at, regex(payload, "…"). Combine with AND, OR, NOT.',
  stream:
    'Bare text searches payloads (protobuf in its text form) and metadata. Fields: payload:"…", metadata:"…", metadata.<key>, ' +
    'direction = "request" or "response", framing = "grpc", flags, length, compressed, created_at, regex(payload, "…"). ' +
    "Combine with AND, OR, NOT.",
};
