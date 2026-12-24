// What a read-only pane shows of a raw text: the text itself, or its
// prettified form once a worker has made it. Give each pane its own and call
// `sync` whenever anything it depends on may have changed; draw the state
// with ShownText.svelte.
import { writable } from "svelte/store";
import { messageBody } from "../httpHighlight.js";
import { SLICE, textInSlices } from "../editorText.js";
import { canPrettify } from "./formatters.js";
import { prettify as prettifyInWorker } from "./client.js";

/** A raw body longer than this stays raw until asked: for memory's sake, not the formatter's. */
export const PRETTIFY_LIMIT = 10 * 1024 * 1024;
/** Milliseconds without a text before the skeleton shows. */
export const SKELETON_MS = 100;

/** The clock the panes wait on; tests give their own. */
export const realTimer = { set: (run, ms) => setTimeout(run, ms), clear: (handle) => clearTimeout(handle) };

const NOTHING = Object.freeze({ text: null, doc: null, prettified: false, bodyLength: 0, failed: false });

/**
 * A store of what the pane shows:
 *
 * - `text`: the text on show, prettified or raw; null while nothing is.
 * - `doc`: the same for the editor (`DrawerEditor`'s `value`), a CodeMirror
 *   document when it is large.
 * - `prettified`: whether `text` differs from the raw text.
 * - `bodyLength`: the raw body's length, which highlighting counts.
 * - `pending`: whether another text is on its way.
 * - `skeleton`: whether to draw the skeleton in the text's place.
 * - `tooLarge`: the raw body's length when only that keeps it raw, else 0.
 * - `chunked`: whether the body is still in chunks, which Prettify never changes.
 * - `failed`: whether the text is raw because the formatter failed.
 */
export function createShownText({ prettify = prettifyInWorker, timer = realTimer, limit = PRETTIFY_LIMIT } = {}) {
  let state = { ...NOTHING, pending: false, skeleton: false, tooLarge: 0, chunked: false };
  const store = writable(state);
  const set = (patch) => store.set((state = { ...state, ...patch }));

  let input = {};
  let anyway = false;
  let tooLarge = 0;
  let scan = null;
  let delay = null;

  function stop() {
    scan?.abort();
    scan = null;
    timer.clear(delay);
  }

  function show(raw, bodyLength, { text, doc }, failed = false) {
    stop();
    set({ text, doc, failed, prettified: text !== raw, bodyLength, pending: false, skeleton: false, tooLarge });
  }

  async function load(wanted, body, bodyLength, signal) {
    const { text: raw, kept } = input;
    let ready = { text: raw, doc: raw };
    let failed = false;
    try {
      const text = wanted ? await prettify(raw, { from: body.from, format: body.format, signal }) : raw;
      if (signal.aborted) return;
      ready = { text, doc: text.length > SLICE ? await textInSlices(text, { signal }) : text };
      if (wanted) kept?.set(raw, ready);
    } catch (error) {
      if (signal.aborted) return;
      console.error("Prettify failed:", error);
      failed = wanted;
    }
    if (!signal.aborted) show(raw, bodyLength, ready, failed);
  }

  function start(moved) {
    stop();
    const { text: raw, on, format, kept } = input;
    const body = format === undefined ? messageBody(raw) : { from: 0, format };
    const bodyLength = raw.length - body.from;
    if (state.chunked !== Boolean(body.chunked)) set({ chunked: Boolean(body.chunked) });
    const formats = Boolean(on) && canPrettify(body.format);
    tooLarge = formats && !anyway && bodyLength > limit ? bodyLength : 0;
    const wanted = formats && !tooLarge;

    const ready = wanted ? kept?.get(raw) : raw.length <= SLICE ? { text: raw, doc: raw } : null;
    if (ready) return show(raw, bodyLength, ready);

    // The pair's own text stays until the next is ready; another pair's never.
    const leaves = moved || !state.text ? { ...NOTHING, skeleton: state.skeleton && !moved } : null;
    set({ ...leaves, pending: true, tooLarge });
    delay = timer.set(() => set({ ...NOTHING, skeleton: true }), SKELETON_MS);
    scan = new AbortController();
    load(wanted, body, bodyLength, scan.signal);
  }

  return {
    subscribe: store.subscribe,

    /**
     * Shows `text`, prettified when `on`. `id` says whose text it is: text of
     * another `id` leaves at once, the same one's stays until the new text is
     * ready. `text` is an HTTP message unless `format` names a bare body's
     * format (null for none). `kept`, { get(raw), set(raw, value) }, may hold
     * on to a pair's prettified text. The same input again does nothing.
     */
    sync({ id, text, on, format, kept }) {
      const before = input;
      input = { id, text: text ?? "", on: Boolean(on), format, kept };
      const moved = before.id !== id;
      if (!moved && before.text === input.text && before.on === input.on && before.format === format) return;
      if (moved) anyway = false;
      start(moved);
    },

    /** Prettifies this pair's text although it is over the limit. */
    prettifyAnyway() {
      anyway = true;
      start(false);
    },

    /**
     * What a copy of pair `id` takes: the text on show, or the pane's raw
     * text while another is on its way. `raw`, the caller's own raw text, is
     * for a pair the pane doesn't hold or has no text of yet.
     */
    textFor(id, raw = "") {
      if (String(input.id) !== String(id)) return raw;
      return (!state.pending && state.text) || input.text || raw;
    },

    /** Ends the work; the store keeps its last state. */
    destroy: stop,
  };
}
