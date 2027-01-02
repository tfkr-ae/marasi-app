// Prettify in an editor whose text is sent: a Launchpad draft, a held
// Checkpoint item, an injected message, an Armory template. Prettifying is an
// ordinary edit (docs/adr/2026-12-22-editable-panes-send-the-text-they-show.md):
// it replaces the editor's text in one undo step and reports it through
// `onChange`, as typing does, so what is sent is always what shows, with the
// line endings the editor itself doesn't keep (lineEndings.js). Nothing
// here changes a text but `toggle`, `set`, `replaceText` and `prettifyAnyway`.
// EditableText.svelte is the editor that goes with it.
import { EditorSelection, StateEffect, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { invertedEffects, isolateHistory } from "@codemirror/commands";
import { writable } from "svelte/store";
import { messageBody } from "../httpHighlight.js";
import { textInSlices } from "../editorText.js";
import { compact as compactInWorker, prettifyToSend, sendOffer } from "./client.js";
import { canPrettify } from "./formatters.js";
import { lengthFollows } from "./lengthFollows.js";
import { endingsIn, endingsOf, lineEndings, mapChangesToDoc, sameEndings, textIn, withEndings } from "./lineEndings.js";
import { isSpace } from "./lines.js";
import { PRETTIFY_LIMIT, realTimer } from "./shownText.js";

// A line break means something in these, so they aren't offered.
const LINES_MATTER = new Set(["form", "ndjson"]);

/** A body up to this long is checked on every keystroke, a longer one in a worker. It takes up to 1.5 ms. */
const CHECKED = 16 * 1024;
/** Milliseconds without typing before a longer one is checked again. */
export const PAUSE_MS = 300;

/**
 * Whether Prettify could be offered for a text to send whose body is of `format`.
 * Not where U+FFFD stands for bytes that weren't UTF-8: sending the text would
 * change those too.
 */
const canOffer = (text, format) => canPrettify(format) && !LINES_MATTER.has(format) && !text.includes("\uFFFD");

// Whether two documents hold the same text. By their lines, which are mostly
// the same strings: the documents' own `eq` takes three times as long.
function sameDoc(a, b) {
  if (a === b) return true;
  if (a.length !== b.length || a.lines !== b.lines) return false;
  const lines = b.toJSON();
  return a.toJSON().every((line, i) => line === lines[i]);
}

// What an editor's prettified text was made from, null while it isn't
// prettified: { raw, pretty, oneLineJson }, the first two { text, doc, endings },
// a text as the store has it, as the editor does, which reads "\r\n" as "\n",
// and its line endings (lineEndings.js). It is
// part of the editor's state, so undo and redo bring it back with the text.
const setOrigin = StateEffect.define();
const originField = StateField.define({
  create: () => null,
  update: (origin, tr) => tr.effects.reduce((now, effect) => (effect.is(setOrigin) ? effect.value : now), origin),
});
const undoOrigin = invertedEffects.of((tr) =>
  tr.effects.some((effect) => effect.is(setOrigin)) ? [setOrigin.of(tr.startState.field(originField))] : [],
);

/**
 * Remembers what each prettified text was made from after its editor closes,
 * by the id of the draft or item it is the text of. It answers only for the
 * very text it was told, so one that was reverted, replaced or edited
 * elsewhere counts as raw.
 */
export function createPrettifiedMemory({ maxTexts = 50, maxSize = 64 * 1024 * 1024 } = {}) {
  const known = new Map(); // id -> { text, origin }
  const sizeOf = ({ text, origin }) => text.length + origin.raw.text.length;
  return {
    get(id, text) {
      const entry = known.get(id);
      return entry?.text === text ? entry.origin : null;
    },
    set(id, text, origin) {
      known.delete(id);
      if (!origin) return;
      known.set(id, { text, origin });
      let size = 0;
      for (const entry of known.values()) size += sizeOf(entry);
      while (known.size > 1 && (known.size > maxTexts || size > maxSize)) {
        const [oldest, entry] = known.entries().next().value;
        size -= sizeOf(entry);
        known.delete(oldest);
      }
    },
  };
}
const appMemory = createPrettifiedMemory();

/**
 * Where the text at `pos` of `before` is in `after`. Their bodies start at
 * `from` and `fromAfter` and differ only in whitespace, their heads only in
 * the digits of Content-Length.
 */
export function followText(before, after, from, pos, fromAfter = from) {
  if (pos <= from) {
    if (from === fromAfter) return pos;
    const a = before.sliceString(0, from);
    const b = after.sliceString(0, fromAfter);
    let same = 0;
    while (a[same] === b[same]) same++;
    return pos <= same ? pos : Math.max(same, pos + fromAfter - from);
  }
  // Beside a character, the position stays beside it: the next one, else the last.
  const next = pos < before.length && !isSpace(before.sliceString(pos, pos + 1).charCodeAt(0));
  let left = next ? 1 : 0;
  for (const part of before.iterRange(from, pos)) {
    for (let i = 0; i < part.length; i++) if (!isSpace(part.charCodeAt(i))) left++;
  }
  if (!left) return fromAfter;
  let at = fromAfter;
  for (const part of after.iterRange(fromAfter)) {
    for (let i = 0; i < part.length; i++) {
      if (!isSpace(part.charCodeAt(i)) && --left === 0) return at + i + (next ? 0 : 1);
    }
    at += part.length;
  }
  return after.length;
}

// The one change that makes `after` of `before`, leaving out what both start
// and end with.
function difference(before, after) {
  const shorter = Math.min(before.length, after.length);
  let from = 0;
  while (from < shorter && before.charCodeAt(from) === after.charCodeAt(from)) from++;
  let end = 0;
  while (end < shorter - from && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) end++;
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
}

/**
 * One editor's Prettify, a store of:
 *
 * - `offered`: whether to show the button: Prettify would change the text, or
 *   is on. For a long body the last answer holds until typing pauses.
 * - `prettified`: whether the text is prettified, edited since or not.
 * - `pending`: whether a scan is running. The text stays, and can be edited.
 * - `tooLarge`: the body's length when it is over the limit and waits for
 *   `prettifyAnyway`, else 0.
 *
 * `onChange(text)` hears every change of the text, typed or not. `bodyOf(text)`
 * gives { from, format }, where the text's body starts and what it is, null when
 * it can't be prettified; an HTTP message's by default. `prettify` and
 * `compact` (client.js) do the work, and `offer`, { now, later }, says whether
 * `prettify` would change a text.
 * `isMessage()` says whether the text is an HTTP message, empty or not, and
 * `followLength(follows)` gives the extension that keeps its Content-Length right
 * while its body is typed in, where `follows()` is true.
 * `topOf(view)` gives the position at the pane's top, null when it isn't
 * scrolled.
 */
export function createEditableText({
  onChange = () => {},
  bodyOf = messageBody,
  isMessage = () => true,
  followLength = lengthFollows,
  topOf = () => null,
  prettify = prettifyToSend,
  compact = compactInWorker,
  offer = sendOffer,
  timer = realTimer,
  limit = PRETTIFY_LIMIT,
  memory = appMemory,
} = {}) {
  let view = null;
  let id = null;
  let text = "";
  let readonly = false;
  let loaded = null; // The text as it was given: { text, doc, endings }.
  let compacted = null;
  let replacing = null; // What `replace` is putting in, while it does.
  let opening = null; // The origin the editor's next state starts with.
  let scan = null;
  let tooLarge = 0;
  let able = false; // Whether the text is one that can be offered Prettify.
  let useful = false; // The last answer to whether Prettify would change it.
  let asked = null; // What that is, or will be, the answer for: { text, from, format }.
  let asking = null; // The worker's check.
  let pause = null;

  const originNow = () => view?.state.field(originField) ?? null;
  let lastPublished = { offered: false, prettified: false, pending: false, tooLarge: 0 };
  const store = writable(lastPublished);
  const publish = () => {
    const prettified = Boolean(originNow());
    const offered = !readonly && (prettified || (able && useful));
    const pending = Boolean(scan);
    if (
      lastPublished.offered === offered &&
      lastPublished.prettified === prettified &&
      lastPublished.pending === pending &&
      lastPublished.tooLarge === tooLarge
    ) {
      return;
    }
    lastPublished = { offered, prettified, pending, tooLarge };
    store.set(lastPublished);
  };

  function stopAsking() {
    asking?.abort();
    asking = null;
    timer.clear(pause);
    asked = null;
  }

  async function ask() {
    const { signal } = (asking = new AbortController());
    const { from, format } = asked;
    let answer = false;
    try {
      answer = await offer.later(text, { from, format, signal });
    } catch (error) {
      if (!signal.aborted) console.error("Checking for Prettify failed:", error);
    }
    if (signal.aborted) return;
    asking = null;
    useful = answer;
    publish();
  }

  // Finds out whether to offer Prettify for the text as it is now, after
  // `wait` ms for a long one. `known`: it would change it.
  function look(wait = 0, known = false) {
    // It is on, and can be turned off whatever the text is.
    if (originNow()) return stopAsking();
    const { from, format } = bodyOf(text);
    able = !readonly && canOffer(text, format);
    if (!able) return stopAsking();
    if (asked && asked.text === text && asked.from === from && asked.format === format) return;
    stopAsking();
    asked = { text, from, format };
    if (known) useful = true;
    else if (text.length - from > CHECKED) pause = timer.set(ask, wait);
    else {
      try {
        useful = offer.now(text, asked);
      } catch (error) {
        console.error("Checking for Prettify failed:", error);
        useful = false;
      }
    }
  }

  function stop() {
    scan?.abort();
    scan = null;
    tooLarge = 0;
  }

  function onUpdate({ docChanged, startState, state }) {
    const before = startState.field(originField);
    const origin = state.field(originField);
    // A line ending is no part of the document (cycleEnding), but is of the text.
    const changed = docChanged || !sameEndings(endingsIn(startState), endingsIn(state));
    if (!changed && before === origin) return;
    let wasRaw = false; // Back to what Prettify made its text from.
    if (changed) {
      // A result of the text before must not replace this one.
      stop();
      // A text that is back to one the editor was given or made needs no
      // putting together again.
      const known = [replacing, compacted, loaded, before?.raw, before?.pretty, origin?.raw, origin?.pretty];
      const endings = endingsIn(state);
      const back = known.find((one) => one && (one === replacing || (sameEndings(one.endings, endings) && sameDoc(one.doc, state.doc))));
      // The next look at it, such as Prettify going off, is then a quick one.
      if (back) back.doc = state.doc;
      text = back?.text ?? textIn(state);
      wasRaw = Boolean(back) && back === before?.raw;
    }
    memory.set(id, text, origin);
    look(changed ? PAUSE_MS : 0, wasRaw);
    publish();
    if (changed) onChange(text);
  }

  // Shows `made` in the text's place as one undo step, with the cursor and
  // the pane's top line on the text they were on.
  function replace(made, origin) {
    const { state } = view;
    const { doc } = made;
    const bodyIn = (whole) => whole.slice(0, bodyOf(whole).from).replace(/\r\n?/g, "\n").length;
    const from = bodyIn(text);
    const fromAfter = bodyIn(made.text);
    const follow = (pos) => followText(state.doc, doc, from, pos, fromAfter);
    const top = topOf(view);
    replacing = made;
    view.dispatch({
      changes: { from: 0, to: state.doc.length, insert: doc },
      selection: EditorSelection.create(
        state.selection.ranges.map(({ anchor, head }) => EditorSelection.range(follow(anchor), follow(head))),
        state.selection.mainIndex,
      ),
      effects: [setOrigin.of(origin), withEndings(state, made.endings), ...(top === null ? [] : [EditorView.scrollIntoView(follow(top), { y: "start" })])],
      annotations: isolateHistory.of("full"),
    });
    replacing = null;
  }

  // Runs `change` on the text in a worker and hands on what it made of it,
  // unless the text changed meanwhile. Null: it left the text as it was.
  async function run(change, done) {
    stop();
    const controller = (scan = new AbortController());
    const { signal } = controller;
    publish();
    let made = null;
    let failed = false;
    try {
      const out = await change(text, { ...bodyOf(text), signal });
      if (out !== text) {
        const doc = await textInSlices(out, { signal });
        made = { text: out, doc, endings: endingsOf(out, doc.lines) };
      }
    } catch (error) {
      if (!signal.aborted) console.error("Prettify failed:", error);
      failed = true;
    }
    if (signal.aborted) return;
    scan = null;
    done(made, failed);
    publish();
  }

  function turnOn(anyway = false) {
    if (!able || !useful) return;
    const { from, format } = bodyOf(text);
    const length = text.length - from;
    if (!anyway && length > limit) {
      tooLarge = length;
      return publish();
    }
    const raw = { text, doc: view.state.doc, endings: endingsIn(view.state) };
    const oneLineJson = format === "json" && !/[\r\n]/.test(text.slice(from).trim());
    return run(prettify, (pretty, failed) => {
      if (pretty) return replace(pretty, { raw, pretty, oneLineJson });
      // After a failure, another press can try again.
      if (failed) return;
      // The text changed since the last answer.
      timer.clear(pause);
      asking?.abort();
      useful = false;
    });
  }

  function turnOff() {
    const { raw, pretty, oneLineJson } = originNow();
    if (sameEndings(pretty.endings, endingsIn(view.state)) && sameDoc(view.state.doc, pretty.doc)) return replace(raw, null);
    // It stays as it is, and only stops counting as prettified.
    const leave = () => view.dispatch({ effects: setOrigin.of(null), annotations: isolateHistory.of("full") });
    if (!oneLineJson || bodyOf(text).format !== "json") return leave();
    return run(compact, (made) => {
      if (!made) return leave();
      compacted = made;
      replace(made, null);
    });
  }

  /** Turns Prettify on or off. The same again does nothing; off also ends a scan. */
  function set(on) {
    if (!view) return;
    if (on) return scan || originNow() ? undefined : turnOn();
    stop();
    return originNow() ? turnOff() : publish();
  }

  return {
    subscribe: store.subscribe,
    set,

    /** What pressing the button does: turns Prettify over, or ends the scan or the offer on show. */
    toggle() {
      if (!scan && !tooLarge) return set(!originNow());
      stop();
      publish();
    },

    /** Prettifies the text although its body is over the limit. */
    prettifyAnyway: () => turnOn(true),

    /** Ends a scan; the text stays as it shows. */
    cancel() {
      if (!scan) return;
      stop();
      publish();
    },

    /**
     * Puts `next` in the text's place as an edit, as typed in another view of
     * it (the Launchpad's Hex): undo takes it back. `alone` keeps it from
     * joining the edits beside it in one undo step, as an undo made there
     * must: joined with its redo, it would be a step that changes nothing.
     */
    replaceText(next, { alone = false } = {}) {
      if (!view || next === text) return;
      const { state } = view;
      const doc = state.toText(next);
      view.dispatch({ changes: difference(state.doc.toString(), doc.toString()), effects: withEndings(state, endingsOf(next, doc.lines)), annotations: alone ? isolateHistory.of("full") : [] });
    },

    /**
     * Applies batch change specs (given in the raw text's offsets) as a single
     * undoable CodeMirror transaction, preserving line endings and triggering
     * Content-Length updates.
     */
    applyChanges(changes, { alone = true } = {}) {
      if (!view || !changes?.length) return;
      const mapped = mapChangesToDoc(text, changes);
      if (!mapped.length) return;
      view.dispatch({
        changes: mapped,
        userEvent: "input",
        annotations: alone ? isolateHistory.of("full") : [],
      });
    },

    /** Looks at the text again after what `bodyOf` says of it changed. */
    refresh() {
      look();
      publish();
    },

    /** The editor's extension. */
    extension: [
      lineEndings(() => ({ text, message: isMessage() })),
      followLength(isMessage),
      originField.init(() => opening),
      undoOrigin,
      EditorView.updateListener.of(onUpdate),
    ],

    /**
     * Takes the text of draft or item `id`, before the editor gets a state
     * with it and this extension. A scan of the text before ends.
     */
    load(given) {
      stop();
      stopAsking();
      able = useful = false;
      ({ id, text, readonly = false } = given);
      compacted = null;
      opening = memory.get(id, text);
    },

    /** Says that `editor` now shows the loaded text. */
    opened(editor) {
      view = editor;
      loaded = { text, doc: view.state.doc, endings: endingsIn(view.state) };
      look();
      publish();
    },

    /** Ends the work. */
    destroy() {
      stop();
      stopAsking();
      view = null;
    },
  };
}
