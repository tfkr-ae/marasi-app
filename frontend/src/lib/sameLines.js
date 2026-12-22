// Whether an editor's text is still the one it was given. CodeMirror reads
// "\r\n" as "\n", so the two compare without the difference.

// The stores ask about the same texts again on every change, and a large one
// takes 10 ms each time, so the last large answers are kept.
const LARGE = 100_000;
const KEPT = 4;
const known = new Map();

function normalised(text) {
  if (text.length <= LARGE) return text.replace(/\r\n/g, "\n");
  let answer = known.get(text);
  if (answer === undefined) {
    if (known.size >= KEPT) known.delete(known.keys().next().value);
    known.set(text, (answer = text.replace(/\r\n/g, "\n")));
  }
  return answer;
}

/** Whether two texts are the same but for "\r\n" and "\n". */
export function sameLines(a, b) {
  a ??= "";
  b ??= "";
  return a === b || normalised(a) === normalised(b);
}
