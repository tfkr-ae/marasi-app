// The Launchpad's Compare diff: matches whole lines first, then finds what
// changed inside the lines that differ. CodeMirror's own diff goes by
// characters and gives up on long texts: two prettified 1 MB bodies with a few
// edits came back as one changed block. It runs in a worker (diffWorker.js).
import { diff } from "@codemirror/merge";

/** Changed lines looked for between two unique ones before giving up. */
const MAX_EDITS = 1000;
/** As MergeView's own: how far the search inside changed lines goes. */
const SCAN_LIMIT = 500;
/**
 * Past this many changes the ones within a stretch of changed lines become
 * one: MergeView looks each up on the UI thread.
 */
export const COARSE_LIMIT = 2000;
/** Lines between the breaks of a long stretch that couldn't be matched, and how far around each to look. */
const BREAK_EVERY = 500;
const BREAK_NEAR = 50;

/**
 * What differs between `a` and `b`, whose lines end in "\n":
 *
 * - `changes`: { fromA, toA, fromB, toB } in order, for MergeView's
 *   `diffConfig.override`.
 * - `precise`: false when a stretch had too little in common to match its lines.
 * - `coarse`: whether there were more than COARSE_LIMIT changes.
 * - `changedLines`: each stretch counts its longer side, so an edited line
 *   counts once.
 */
export function lineDiff(a, b) {
  if (a === b) return { changes: [], precise: true, coarse: false, changedLines: 0 };

  // Trim identical leading and trailing whole lines in a single fast scan
  // before splitting or hashing lines into a Map.
  const aLen = a.length;
  const bLen = b.length;
  const minLen = aLen < bLen ? aLen : bLen;
  let pre = 0;
  let preLineEnd = 0;
  while (pre < minLen && a.charCodeAt(pre) === b.charCodeAt(pre)) {
    if (a.charCodeAt(pre) === 10) preLineEnd = pre + 1;
    pre++;
  }
  // If one string is an exact prefix of the other right at a newline boundary,
  // advance preLineEnd only when the longer string has '\n' next.
  let sufA = aLen;
  let sufB = bLen;
  let sufLineStartA = aLen;
  let sufLineStartB = bLen;
  while (sufA > preLineEnd && sufB > preLineEnd && a.charCodeAt(sufA - 1) === b.charCodeAt(sufB - 1)) {
    sufA--;
    sufB--;
    if (a.charCodeAt(sufA) === 10) {
      sufLineStartA = sufA + 1;
      sufLineStartB = sufB + 1;
    }
  }
  // Keep full-line boundaries on both sides (including trailing newline before suffix).
  // If the entire remaining middle matches at a boundary, include one surrounding line
  // only when needed so end-of-file newline handling matches readLines identically.
  const baseA = preLineEnd;
  const baseB = preLineEnd;
  const hasSuffix = sufLineStartA < aLen && sufLineStartB < bLen && sufLineStartA > baseA && sufLineStartB > baseB;
  const midA = hasSuffix ? a.slice(baseA, sufLineStartA - 1) : a.slice(baseA);
  const midB = hasSuffix ? b.slice(baseB, sufLineStartB - 1) : b.slice(baseB);

  const ids = new Map();
  const [linesA, startsA] = readLines(midA, ids);
  const [linesB, startsB] = readLines(midB, ids);
  const { hunks, precise } = matchLines(linesA, linesB, ids.size, (i) => startsA[i + 1] - startsA[i] - 1);

  const stretches = [];
  let count = 0;
  let changedLines = 0;
  for (const [a0, a1, b0, b1, whole] of hunks) {
    let fromA = startsA[a0];
    let toA = startsA[a1];
    let fromB = startsB[b0];
    let toB = startsB[b1];
    changedLines += Math.max(a1 - a0, b1 - b0);
    // readLines counts a "\n" after the last line, which isn't there in midA/midB.
    // When there is a trimmed suffix, the "\n" after the last middle line IS present in `a`/`b`!
    if (!hasSuffix && a1 === linesA.length && b1 === linesB.length) {
      toA--;
      toB--;
      if (fromA > toA || fromB > toB) {
        fromA--;
        fromB--;
      }
    }
    const absFromA = baseA + fromA;
    const absToA = baseA + toA;
    const absFromB = baseB + fromB;
    const absToB = baseB + toB;
    const found = whole
      ? [{ fromA: absFromA, toA: absToA, fromB: absFromB, toB: absToB }]
      : diff(a.slice(absFromA, absToA), b.slice(absFromB, absToB), { scanLimit: SCAN_LIMIT }).map((change) => ({
          fromA: absFromA + change.fromA,
          toA: absFromA + change.toA,
          fromB: absFromB + change.fromB,
          toB: absFromB + change.toB,
        }));
    stretches.push(found);
    count += found.length;
  }
  const joined = (found) => (found.length > 1 ? [{ ...found[0], toA: found.at(-1).toA, toB: found.at(-1).toB }] : found);
  const coarse = count > COARSE_LIMIT;
  return { changes: (coarse ? stretches.map(joined) : stretches).flat(), precise, coarse, changedLines };
}

/** Each line as a number, the same for equal lines, and where each starts, with the end after the last. */
function readLines(text, ids) {
  const lines = text.split("\n");
  const numbers = new Int32Array(lines.length);
  const starts = new Int32Array(lines.length + 1);
  for (let i = 0; i < lines.length; i++) {
    let id = ids.get(lines[i]);
    if (id === undefined) ids.set(lines[i], (id = ids.size));
    numbers[i] = id;
    starts[i + 1] = starts[i] + lines[i].length + 1;
  }
  return [numbers, starts];
}

/**
 * The ranges of lines that differ, as [fromA, toA, fromB, toB] in order, with
 * true after them for one to show as wholly changed. `lengthOf(i)` is the
 * length of A's line `i`.
 */
function matchLines(a, b, size, lengthOf) {
  const hunks = [];
  let precise = true;
  const countA = new Int32Array(size);
  const countB = new Int32Array(size);
  const placeB = new Int32Array(size);

  // The lines that occur once on each side of the range, as far as they come
  // in the same order (patience diff): flat Int32Arrays of pairs (zero per-pair array allocs).
  function anchors(a0, a1, b0, b1) {
    for (let i = a0; i < a1; i++) countA[a[i]]++;
    for (let j = b0; j < b1; j++) {
      countB[b[j]]++;
      placeB[b[j]] = j;
    }
    const maxPairs = Math.min(a1 - a0, b1 - b0);
    const pairA = new Int32Array(maxPairs);
    const pairB = new Int32Array(maxPairs);
    let nPairs = 0;
    for (let i = a0; i < a1; i++) {
      const v = a[i];
      if (countA[v] === 1 && countB[v] === 1) {
        pairA[nPairs] = i;
        pairB[nPairs] = placeB[v];
        nPairs++;
      }
    }
    for (let i = a0; i < a1; i++) countA[a[i]] = 0;
    for (let j = b0; j < b1; j++) countB[b[j]] = 0;
    return longestRisingFlat(pairA, pairB, nPairs);
  }

  function match(a0, a1, b0, b1) {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) a0++, b0++;
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) a1--, b1--;
    if (a0 === a1 && b0 === b1) return;
    if (a0 === a1 || b0 === b1) return void hunks.push([a0, a1, b0, b1]);

    const matched = anchors(a0, a1, b0, b1);
    if (matched.length) {
      for (let m = 0; m < matched.length; m += 2) {
        const i = matched[m];
        const j = matched[m + 1];
        match(a0, i, b0, j);
        a0 = i + 1;
        b0 = j + 1;
      }
      return match(a0, a1, b0, b1);
    }
    const found = shortestEdits(a, a0, a1, b, b0, b1);
    if (!found) precise = false;
    hunks.push(...(found ?? breakUp(a, a0, a1, b, b0, b1, lengthOf)));
  }

  match(0, a.length, 0, b.length);
  return { hunks, precise };
}

/**
 * A stretch that couldn't be matched, broken every BREAK_EVERY lines or so at
 * a line both sides have about there. MergeView decorates all of a changed
 * stretch as soon as any of it shows. The pieces show as wholly changed.
 */
function breakUp(a, a0, a1, b, b0, b1, lengthOf) {
  const hunks = [];
  const parts = Math.floor(Math.max(a1 - a0, b1 - b0) / BREAK_EVERY);
  let fromA = a0;
  let fromB = b0;
  for (let part = 1; part < parts; part++) {
    const nearA = a0 + Math.floor(((a1 - a0) * part) / parts);
    const nearB = b0 + Math.floor(((b1 - b0) * part) / parts);
    const places = new Map();
    for (let j = Math.max(fromB, nearB - BREAK_NEAR); j < Math.min(b1, nearB + BREAK_NEAR); j++) places.set(b[j], j);
    for (let i = Math.max(fromA, nearA - BREAK_NEAR); i < Math.min(a1, nearA + BREAK_NEAR); i++) {
      // MergeView joins changes with fewer than three characters between them.
      if (!places.has(a[i]) || lengthOf(i) < 3) continue;
      const j = places.get(a[i]);
      if (i > fromA || j > fromB) hunks.push([fromA, i, fromB, j, true]);
      fromA = i + 1;
      fromB = j + 1;
      break;
    }
  }
  if (fromA < a1 || fromB < b1) hunks.push([fromA, a1, fromB, b1, parts > 1]);
  return hunks;
}

/** The longest run of (pairA, pairB) whose pairB values rise; returns interleaved [a0, b0, a1, b1, ...]. */
function longestRisingFlat(pairA, pairB, n) {
  if (n === 0) return new Int32Array(0);
  const tails = new Int32Array(n);
  const before = new Int32Array(n);
  let tLen = 0;
  for (let i = 0; i < n; i++) {
    const val = pairB[i];
    let low = 0;
    let high = tLen;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairB[tails[middle]] < val) low = middle + 1;
      else high = middle;
    }
    before[i] = low > 0 ? tails[low - 1] : -1;
    tails[low] = i;
    if (low === tLen) tLen++;
  }
  const run = new Int32Array(tLen * 2);
  let idx = tLen * 2;
  for (let i = tails[tLen - 1]; i >= 0; i = before[i]) {
    run[--idx] = pairB[i];
    run[--idx] = pairA[i];
  }
  return run;
}

/** Myers' shortest edit script between two ranges as ranges that differ, or null past MAX_EDITS. */
function shortestEdits(a, a0, a1, b, b0, b1) {
  const lenA = a1 - a0;
  const lenB = b1 - b0;
  const most = Math.min(lenA + lenB, MAX_EDITS);
  const reach = new Int32Array(2 * most + 3);
  const middle = most + 1;
  const steps = [];
  for (let edits = 0; edits <= most; edits++) {
    steps.push(reach.slice(middle - edits - 1, middle + edits + 2));
    for (let k = -edits; k <= edits; k += 2) {
      let x = k === -edits || (k !== edits && reach[middle + k - 1] < reach[middle + k + 1]) ? reach[middle + k + 1] : reach[middle + k - 1] + 1;
      while (x < lenA && x - k < lenB && a[a0 + x] === b[b0 + x - k]) x++;
      reach[middle + k] = x;
      if (x >= lenA && x - k >= lenB) return editsBack(steps, lenA, lenB, a0, b0);
    }
  }
  return null;
}

/** Walks the search back from its end, joining edits that touch. */
function editsBack(steps, lenA, lenB, a0, b0) {
  const hunks = [];
  let x = lenA;
  let y = lenB;
  for (let edits = steps.length - 1; edits > 0; edits--) {
    // `reach` as it was before this edit, whose diagonal k is at k + edits + 1.
    const reach = steps[edits];
    const at = (k) => reach[k + edits + 1];
    const k = x - y;
    const down = k === -edits || (k !== edits && at(k - 1) < at(k + 1));
    const fromX = down ? at(k + 1) : at(k - 1);
    const fromY = fromX - (down ? k + 1 : k - 1);
    const [toX, toY] = down ? [fromX, fromY + 1] : [fromX + 1, fromY];
    const next = hunks.at(-1);
    if (next && next[0] === a0 + toX && next[2] === b0 + toY) {
      next[0] = a0 + fromX;
      next[2] = b0 + fromY;
    } else hunks.push([a0 + fromX, a0 + toX, b0 + fromY, b0 + toY]);
    x = fromX;
    y = fromY;
  }
  return hunks.reverse();
}
