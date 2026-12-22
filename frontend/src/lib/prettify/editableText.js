// Prettify in an editor whose text is sent: a Launchpad draft, a held
// Checkpoint item, an injected message, an Armory template. Prettifying is an
// ordinary edit (docs/adr/2026-12-22-editable-panes-send-the-text-they-show.md):
// it replaces the editor's text in one undo step and reports it through
// `onChange`, as typing does, so what is sent is always what shows. Nothing
// here changes a text but `toggle`, `set` and `prettifyAnyway`.
// EditableText.svelte is the editor that goes with it.
import { EditorSelection, StateEffect, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { invertedEffects, isolateHistory } from "@codemirror/commands";
import { writable } from "svelte/store";
import { messageBody } from "../httpHighlight.js";
import { textInSlices } from "../editorText.js";
import { compact as compactInWorker, prettifyToSend } from "./client.js";
import { canPrettify } from "./formatters.js";
import { PRETTIFY_LIMIT } from "./shownText.js";

// A line break means something in these, so they aren't offered.
const LINES_MATTER = new Set(["form", "ndjson"]);

/**
 * Whether Prettify is offered for a text to send whose body is of `format`.
 * Not where U+FFFD stands for bytes that weren't UTF-8: sending the text would
 * change those too.
 */
const offers = (text, format) => canPrettify(format) && !LINES_MATTER.has(format) && !text.includes("\uFFFD");

// Whether two documents hold the same text. By their lines, which are mostly
// the same strings: the documents' own `eq` takes three times as long.
function sameDoc(a, b) {
  if (a === b) return true;
  if (a.length !== b.length || a.lines !== b.lines) return false;
  const lines = b.toJSON();
  return a.toJSON().every((line, i) => line === lines[i]);
}

// What an editor's prettified text was made from, null while it isn't
// prettified: { raw, pretty, oneLineJson }, the first two { text, doc }, a text
// as the store has it and as the editor does, which reads "\r\n" as "\n". It is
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

const isSpace = (c) => c === 32 || (c >= 9 && c <= 13);

/**
 * Where the text at `pos` of `before` is in `after`, which differs from it
 * only in whitespace past `from`.
 */
export function followText(before, after, from, pos) {
  if (pos <= from) return pos;
  // Beside a character, the position stays beside it: the next one, else the last.
  const next = pos < before.length && !isSpace(before.sliceString(pos, pos + 1).charCodeAt(0));
  let left = next ? 1 : 0;
  for (const part of before.iterRange(from, pos)) {
    for (let i = 0; i < part.length; i++) if (!isSpace(part.charCodeAt(i))) left++;
  }
  if (!left) return from;
  let at = from;
  for (const part of after.iterRange(from)) {
    for (let i = 0; i < part.length; i++) {
      if (!isSpace(part.charCodeAt(i)) && --left === 0) return at + i + (next ? 0 : 1);
    }
    at += part.length;
  }
  return after.length;
}

/**
 * One editor's Prettify, a store of:
 *
 * - `offered`: whether to show the button.
 * - `prettified`: whether the text is prettified, edited since or not.
 * - `pending`: whether a scan is running. The text stays, and can be edited.
 * - `tooLarge`: the body's length when it is over the limit and waits for
 *   `prettifyAnyway`, else 0.
 *
 * `onChange(text)` hears every change of the text, typed or not. `bodyOf(text)`
 * gives { from, format }, where the text's body starts and what it is; an HTTP
 * message's by default. `prettify` and `compact` (client.js) do the work.
 * `topOf(view)` gives the position at the pane's top, null when it isn't
 * scrolled.
 */
export function createEditableText({
  onChange = () => {},
  bodyOf = messageBody,
  topOf = () => null,
  prettify = prettifyToSend,
  compact = compactInWorker,
  limit = PRETTIFY_LIMIT,
  memory = appMemory,
} = {}) {
  let view = null;
  let id = null;
  let text = "";
  let readonly = false;
  let loaded = null; // The text as it was given: { text, doc }.
  let compacted = null;
  let replacing = null; // What `replace` is putting in, while it does.
  let opening = null; // The origin the editor's next state starts with.
  let scan = null;
  let tooLarge = 0;

  const originNow = () => view?.state.field(originField) ?? null;
  const store = writable({ offered: false, prettified: false, pending: false, tooLarge: 0 });
  const publish = () => {
    const prettified = Boolean(originNow());
    store.set({
      offered: !readonly && (prettified || offers(text, bodyOf(text).format)),
      prettified,
      pending: Boolean(scan),
      tooLarge,
    });
  };

  function stop() {
    scan?.abort();
    scan = null;
    tooLarge = 0;
  }

  function onUpdate({ docChanged, startState, state }) {
    const before = startState.field(originField);
    const origin = state.field(originField);
    if (!docChanged && before === origin) return;
    if (docChanged) {
      // A result of the text before must not replace this one.
      stop();
      // A text that is back to one the editor was given or made is that very
      // text, line endings included.
      const known = [replacing, compacted, loaded, before?.raw, before?.pretty, origin?.raw, origin?.pretty];
      text = known.find((one) => one && (one === replacing || sameDoc(one.doc, state.doc)))?.text ?? state.doc.toString();
    }
    memory.set(id, text, origin);
    publish();
    if (docChanged) onChange(text);
  }

  // Shows `made` in the text's place as one undo step, with the cursor and
  // the pane's top line on the text they were on.
  function replace(made, origin) {
    const { state } = view;
    const { doc } = made;
    const from = text.slice(0, bodyOf(text).from).replace(/\r\n?/g, "\n").length;
    const follow = (pos) => followText(state.doc, doc, from, pos);
    const top = topOf(view);
    replacing = made;
    view.dispatch({
      changes: { from: 0, to: state.doc.length, insert: doc },
      selection: EditorSelection.create(
        state.selection.ranges.map(({ anchor, head }) => EditorSelection.range(follow(anchor), follow(head))),
        state.selection.mainIndex,
      ),
      effects: [setOrigin.of(origin), ...(top === null ? [] : [EditorView.scrollIntoView(follow(top), { y: "start" })])],
      annotations: isolateHistory.of("full"),
    });
    replacing = null;
    // The editor makes a document of its own, which is quicker to recognize.
    made.doc = view.state.doc;
  }

  // Runs `change` on the text in a worker and hands on what it made of it,
  // unless the text changed meanwhile. Null: it left the text as it was.
  async function run(change, done) {
    stop();
    const controller = (scan = new AbortController());
    const { signal } = controller;
    publish();
    let made = null;
    try {
      const out = await change(text, { ...bodyOf(text), signal });
      if (out !== text) made = { text: out, doc: await textInSlices(out, { signal }) };
    } catch (error) {
      if (!signal.aborted) console.error("Prettify failed:", error);
    }
    if (signal.aborted) return;
    scan = null;
    done(made);
    publish();
  }

  function turnOn(anyway = false) {
    const { from, format } = bodyOf(text);
    if (readonly || !offers(text, format)) return;
    const length = text.length - from;
    if (!anyway && length > limit) {
      tooLarge = length;
      return publish();
    }
    const raw = { text, doc: view.state.doc };
    const oneLineJson = format === "json" && !/[\r\n]/.test(text.slice(from).trim());
    return run(prettify, (pretty) => pretty && replace(pretty, { raw, pretty, oneLineJson }));
  }

  function turnOff() {
    const { raw, pretty, oneLineJson } = originNow();
    if (sameDoc(view.state.doc, pretty.doc)) return replace(raw, null);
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

    /** Looks at the text again after what `bodyOf` says of it changed. */
    refresh: publish,

    /** The editor's extension. */
    extension: [originField.init(() => opening), undoOrigin, EditorView.updateListener.of(onUpdate)],

    /**
     * Takes the text of draft or item `id`, before the editor gets a state
     * with it and this extension. A scan of the text before ends.
     */
    load(given) {
      stop();
      ({ id, text, readonly = false } = given);
      compacted = null;
      opening = memory.get(id, text);
    },

    /** Says that `editor` now shows the loaded text. */
    opened(editor) {
      view = editor;
      loaded = { text, doc: view.state.doc };
      publish();
    },

    /** Ends the work. */
    destroy() {
      stop();
      view = null;
    },
  };
}
