// Whether an editor's text is still the one it was given, whichever of
// "\r\n" and "\n" ends its lines.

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

// Whether the two already differ near their start, which spares most large
// texts the rest: a prettified body differs at its second character.
function differSoon(a, b) {
  const end = Math.min(a.length, b.length, LARGE);
  let j = 0;
  for (let i = 0; i < end && j < end; i++, j++) {
    if (a[i] === "\r" && a[i + 1] === "\n") i++;
    if (b[j] === "\r" && b[j + 1] === "\n") j++;
    if (a[i] !== b[j]) return true;
  }
  return false;
}

/** Whether two texts are the same but for "\r\n" and "\n". */
export function sameLines(a, b) {
  a ??= "";
  b ??= "";
  return a === b || (!differSoon(a, b) && normalised(a) === normalised(b));
}
