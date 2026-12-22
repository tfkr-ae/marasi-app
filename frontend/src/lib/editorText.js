// Builds an editor's document from a large string without holding the UI
// thread. CodeMirror splits a string into lines and builds its tree in one
// call, which takes about 100 ms for 16 MB of prettified JSON; an editor
// given the finished document (as its `doc`, or `DrawerEditor`'s `value`
// when read-only) skips that.
import { Text } from "@codemirror/state";
import { nextTask } from "./nextTask.js";

/** Characters in a slice: a few ms of work. */
export const SLICE = 1_000_000;

/**
 * The document of `string`, as CodeMirror makes it, built a slice at a time
 * with the UI thread free between slices. Rejects with the signal's reason
 * once `signal` aborts.
 */
export async function textInSlices(string, { size = SLICE, signal } = {}) {
  let text = Text.empty;
  let from = 0;
  while (from < string.length) {
    signal?.throwIfAborted();
    // A slice ends after a "\n", so no "\r\n" is cut in two.
    const newline = string.indexOf("\n", from + size - 1);
    const to = newline < 0 ? string.length : newline + 1;
    text = text.append(Text.of(string.slice(from, to).split(/\r\n?|\n/)));
    from = to;
    if (from < string.length) await nextTask();
  }
  signal?.throwIfAborted();
  return text;
}
