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
 * What differs between `a` and `b`, whose lines end in "\n": { changes,
 * precise }. `changes` are { fromA, toA, fromB, toB } in order, for
 * MergeView's `diffConfig.override`; `precise` is false when a stretch had
 * too little in common to match its lines.
 */
export function lineDiff(a, b) {
  const ids = new Map();
  const [linesA, startsA] = readLines(a, ids);
  const [linesB, startsB] = readLines(b, ids);
  const { hunks, precise } = matchLines(linesA, linesB, ids.size);

  const changes = [];
  for (const [a0, a1, b0, b1] of hunks) {
    let [fromA, toA, fromB, toB] = [startsA[a0], startsA[a1], startsB[b0], startsB[b1]];
    // readLines counts a "\n" after the last line, which isn't there. Lines
    // added or removed at the end take the one before them instead.
    if (a1 === linesA.length && b1 === linesB.length) {
      toA--;
      toB--;
      if (fromA > toA || fromB > toB) {
        fromA--;
        fromB--;
      }
    }
    for (const change of diff(a.slice(fromA, toA), b.slice(fromB, toB), { scanLimit: SCAN_LIMIT })) {
      changes.push({ fromA: fromA + change.fromA, toA: fromA + change.toA, fromB: fromB + change.fromB, toB: fromB + change.toB });
    }
  }
  return { changes, precise };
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

/** The ranges of lines that differ, as [fromA, toA, fromB, toB] in order. */
function matchLines(a, b, size) {
  const hunks = [];
  let precise = true;
  const countA = new Int32Array(size);
  const countB = new Int32Array(size);
  const placeB = new Int32Array(size);

  // The lines that occur once on each side of the range, as far as they come
  // in the same order (patience diff): pairs of places, or [] for none.
  function anchors(a0, a1, b0, b1) {
    for (let i = a0; i < a1; i++) countA[a[i]]++;
    for (let j = b0; j < b1; j++) {
      countB[b[j]]++;
      placeB[b[j]] = j;
    }
    const pairs = [];
    for (let i = a0; i < a1; i++) if (countA[a[i]] === 1 && countB[a[i]] === 1) pairs.push([i, placeB[a[i]]]);
    for (let i = a0; i < a1; i++) countA[a[i]] = 0;
    for (let j = b0; j < b1; j++) countB[b[j]] = 0;
    return longestRising(pairs);
  }

  function match(a0, a1, b0, b1) {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) a0++, b0++;
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) a1--, b1--;
    if (a0 === a1 && b0 === b1) return;
    if (a0 === a1 || b0 === b1) return void hunks.push([a0, a1, b0, b1]);

    const matched = anchors(a0, a1, b0, b1);
    if (matched.length) {
      for (const [i, j] of matched) {
        match(a0, i, b0, j);
        a0 = i + 1;
        b0 = j + 1;
      }
      return match(a0, a1, b0, b1);
    }
    const found = shortestEdits(a, a0, a1, b, b0, b1);
    if (!found) precise = false;
    hunks.push(...(found ?? [[a0, a1, b0, b1]]));
  }

  match(0, a.length, 0, b.length);
  return { hunks, precise };
}

/** The longest run of `pairs` whose second numbers rise; the first already do. */
function longestRising(pairs) {
  const tails = [];
  const before = new Array(pairs.length);
  for (let i = 0; i < pairs.length; i++) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairs[tails[middle]][1] < pairs[i][1]) low = middle + 1;
      else high = middle;
    }
    before[i] = low ? tails[low - 1] : -1;
    tails[low] = i;
  }
  const run = [];
  for (let i = tails.at(-1) ?? -1; i >= 0; i = before[i]) run.push(pairs[i]);
  return run.reverse();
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
