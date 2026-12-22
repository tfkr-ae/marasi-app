// What a comparison shows of its two raw texts: both prettified or neither,
// as a diff of one prettified side against a raw one says nothing. It is two
// `createShownText`s that change together, and what differs between them.
// Call `sync` whenever anything it depends on may have changed.
import { writable } from "svelte/store";
import { messageBody } from "../httpHighlight.js";
import { canPrettify } from "./formatters.js";
import { createShownText, PRETTIFY_LIMIT, realTimer, SKELETON_MS } from "./shownText.js";

const NOTHING = Object.freeze({ a: null, b: null, diff: null });
const SIDES = ["a", "b"];
// The pair has one skeleton of its own.
const NO_TIMER = { set() {}, clear() {} };

/**
 * A store of what the comparison shows:
 *
 * - `a`, `b`: each side as `createShownText`'s state; both null while
 *   nothing shows.
 * - `diff`: what `compare(a, b, { signal })` resolved to for the two texts on
 *   show; null when it failed.
 * - `pending`, `skeleton`: as `createShownText`'s, for the two together.
 * - `tooLarge`: the larger raw body's length when only that keeps both raw,
 *   else 0.
 * - `chunked`: whether a body is still in chunks, which keeps both raw.
 */
export function createShownPair({ compare, limit = PRETTIFY_LIMIT, timer = realTimer, ...options }) {
  let state = { ...NOTHING, pending: false, skeleton: false, tooLarge: 0, chunked: false };
  const store = writable(state);
  const set = (patch) => store.set((state = { ...state, ...patch }));

  let input = {};
  let anyway = false;
  let tooLarge = 0;
  let syncing = true;
  let comparing = null;
  let delay = null;
  const now = {};

  function stop() {
    comparing?.abort();
    comparing = null;
    timer.clear(delay);
  }

  // Compares the two texts once both are ready.
  async function next() {
    if (syncing || now.a.pending || now.b.pending) return;
    comparing?.abort();
    const { signal } = (comparing = new AbortController());
    // The side that could be prettified goes raw with the one that failed,
    // once this answer has reached both.
    if (now.a.failed || now.b.failed) {
      await null;
      return signal.aborted ? undefined : showSides(false);
    }
    const { a, b } = now;
    let diff = null;
    try {
      diff = await compare(a.text, b.text, { signal });
    } catch (error) {
      if (!signal.aborted) console.error("Compare's diff failed:", error);
    }
    if (signal.aborted) return;
    stop();
    set({ a, b, diff, pending: false, skeleton: false, tooLarge });
  }

  const sides = {};
  for (const side of SIDES) {
    sides[side] = createShownText({ ...options, limit: Infinity, timer: NO_TIMER });
    sides[side].subscribe((shown) => {
      now[side] = shown;
      next();
    });
  }

  function start(moved) {
    stop();
    const bodies = SIDES.map((side) => ({ ...messageBody(input[side]), length: input[side].length }));
    const longest = Math.max(...bodies.map((body) => body.length - body.from));
    const formats = input.on && bodies.every((body) => canPrettify(body.format));
    tooLarge = formats && !anyway && longest > limit ? longest : 0;

    // The pair's own texts stay until the next are ready; another pair's never.
    set({ ...(moved && { ...NOTHING, skeleton: false }), pending: true, tooLarge, chunked: bodies.some((body) => body.chunked) });
    delay = timer.set(() => set({ ...NOTHING, skeleton: true }), SKELETON_MS);
    showSides(formats && !tooLarge);
  }

  function showSides(on) {
    syncing = true;
    for (const side of SIDES) sides[side].sync({ id: input.id, text: input[side], on });
    syncing = false;
    next();
  }

  return {
    subscribe: store.subscribe,

    /** Shows the HTTP messages `a` and `b`, prettified when `on`. `id` says whose they are, as in `createShownText`. */
    sync({ id, a, b, on }) {
      const before = input;
      input = { id, a: a ?? "", b: b ?? "", on: Boolean(on) };
      const moved = before.id !== id;
      if (!moved && before.a === input.a && before.b === input.b && before.on === input.on) return;
      if (moved) anyway = false;
      start(moved);
    },

    /** Prettifies this pair's texts although one is over the limit. */
    prettifyAnyway() {
      anyway = true;
      start(false);
    },

    /** Ends the work; the store keeps its last state. */
    destroy() {
      stop();
      for (const side of SIDES) sides[side].destroy();
    },
  };
}
