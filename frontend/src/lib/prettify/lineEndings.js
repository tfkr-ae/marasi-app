// Keeps the line endings of a text that is sent while it is edited.
// CodeMirror reads "\r\n", "\r" and "\n" alike and gives them all back as
// "\n", but the bytes matter to who receives them (a request smuggling test
// is made of odd ones). So the editor's state holds each line break's own
// ending beside the document. A break an edit doesn't touch keeps its ending;
// one it adds takes the ending of the line it is added to, or else of the one
// before, and undo brings back what was there.
//
// Most texts have one or two kinds, one after the other, so the endings are
// runs: [ending, count] pairs in the order of the document's breaks.
import { StateEffect, StateField } from "@codemirror/state";
import { invertedEffects, isolateHistory } from "@codemirror/commands";
import { encodeSafe } from "./bytes.js";

const LF = "\n";
const CRLF = "\r\n";
const NONE = Object.freeze([]);
// Past this many runs, a text is put together line by line.
const MANY_RUNS = 200;

const push = (runs, ending, count) => {
  if (!count) return;
  const last = runs[runs.length - 1];
  if (last?.[0] === ending) runs[runs.length - 1] = [ending, last[1] + count];
  else runs.push([ending, count]);
};

/** The runs of `text`, whose document has `lines` lines. */
export function endingsOf(text, lines) {
  let left = lines - 1;
  if (left <= 0) return NONE;
  const firstCR = text.indexOf("\r");
  if (firstCR < 0) return [[LF, left]];

  const runs = [];
  let last = LF;
  let count = 0;
  // For large texts with many CRs (e.g. multi-MB CRLF bodies), a 4-byte SWAR
  // scan over UTF-8 bytes skips non-break words in 4 cycles and beats 1M+
  // JS->C++ indexOf calls by 2x.
  if (text.length >= 65536) {
    const src = encodeSafe(text);
    if (src) {
      const n = src.length;
      const dv = new DataView(src.buffer, src.byteOffset, n);
      const lim = n - 4;
      let i = 0;
      while (i < n) {
        while (i <= lim) {
          const w = dv.getUint32(i, true);
          const x = w ^ 0x0a0a0a0a;
          const y = w ^ 0x0d0d0d0d;
          if ((((x - 0x01010101) & ~x) | ((y - 0x01010101) & ~y)) & 0x80808080) break;
          i += 4;
        }
        const chunkEnd = i + 4 < n ? i + 4 : n;
        while (i < chunkEnd) {
          const b = src[i];
          if (b === 10) {
            left--;
            if (last === LF) count++;
            else {
              push(runs, last, count);
              last = LF;
              count = 1;
            }
          } else if (b === 13) {
            left--;
            let ending;
            if (i + 1 < n && src[i + 1] === 10) {
              ending = CRLF;
              i++;
            } else {
              ending = "\r";
            }
            if (last === ending) count++;
            else {
              push(runs, last, count);
              last = ending;
              count = 1;
            }
          }
          i++;
        }
      }
      push(runs, last, count);
      return runs.length ? runs : NONE;
    }
  }

  const add = (ending) => {
    left--;
    if (ending === last) return count++;
    push(runs, last, count);
    last = ending;
    count = 1;
  };
  let lf = text.indexOf(LF);
  for (let cr = firstCR; cr >= 0; cr = text.indexOf("\r", cr + 1)) {
    for (; lf >= 0 && lf < cr; lf = text.indexOf(LF, lf + 1)) add(LF);
    if (lf === cr + 1) {
      add(CRLF);
      lf = text.indexOf(LF, lf + 1);
    } else add("\r");
  }
  push(runs, last, count);
  // Nothing but "\n" is left, which needn't be looked for.
  push(runs, LF, left);
  return runs.length ? runs : NONE;
}

export const sameEndings = (a, b) => a === b || (a.length === b.length && a.every(([ending, count], i) => ending === b[i][0] && count === b[i][1]));

// The ending of break `index`, undefined where there is none.
function endingAt(runs, index) {
  if (index < 0) return undefined;
  for (const [ending, count] of runs) {
    if (index < count) return ending;
    index -= count;
  }
  return undefined;
}

// `runs` with `remove` breaks at `index` replaced by those of `added`.
function splice(runs, index, remove, added) {
  const out = [];
  let at = 0;
  let placed = false;
  const place = () => {
    if (!placed) for (const [ending, count] of added) push(out, ending, count);
    placed = true;
  };
  for (const [ending, count] of runs) {
    const end = at + count;
    push(out, ending, Math.max(0, Math.min(end, index) - at));
    if (end > index) place();
    push(out, ending, Math.max(0, end - Math.max(at, index + remove)));
    at = end;
  }
  place();
  return out;
}

// How many of the document's breaks belong to an HTTP message's head: those
// up to the empty line's own. All of them while it has no empty line.
function headBreaks(doc) {
  let count = 0;
  for (const line of doc.iterLines()) {
    count++;
    if (!line) return count;
  }
  return Infinity;
}

const setEndings = StateEffect.define();

// { runs, message, home }: the endings; whether the text is an HTTP message,
// so its head and body each go by their own; and the ending a head that has
// none left gets.
function next(value, tr) {
  // An undo step of several edits has one for each, the oldest last.
  const given = tr.effects.findLast((effect) => effect.is(setEndings));
  if (given) return given.value;
  if (!tr.docChanged) return value;
  let { runs } = value;
  const { message, home } = value;
  const before = tr.startState.doc;
  const after = tr.newDoc;
  const changes = [];
  tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
    const add = inserted.lines - 1;
    // Typing inside a line, which has no break to look up.
    if (!add && fromA === toA) return;
    const index = before.lineAt(fromA).number - 1;
    const remove = before.lineAt(toA).number - 1 - index;
    if (add || remove) changes.push({ index, remove, add, at: add ? after.lineAt(fromB).number - 1 : 0 });
  });
  if (!changes.length) return value;

  const adds = changes.some(({ add }) => add);
  const headBefore = adds && message ? headBreaks(before) : 0;
  const headAfter = adds && message ? headBreaks(after) : 0;
  // From the last on, so that the indices before it still hold.
  for (const { index, remove, add, at } of changes.reverse()) {
    const added = [];
    if (add) {
      const previous = endingAt(runs, index - 1);
      const following = endingAt(runs, index + remove);
      const inHead = Math.max(0, Math.min(add, headAfter - at));
      const gone = (i) => (remove && i < headBefore ? endingAt(runs, i) : undefined);
      push(added, (at + add < headAfter ? following : undefined) ?? previous ?? gone(index) ?? home, inHead);
      const goneBody = remove && index + remove > headBefore ? endingAt(runs, index + remove - 1) : undefined;
      push(added, following ?? (at > headAfter ? previous : undefined) ?? goneBody ?? LF, add - inHead);
    }
    runs = splice(runs, index, remove, added);
  }
  return { runs, message, home };
}

const field = StateField.define({ create: () => ({ runs: NONE, message: false, home: LF }), update: next });

const undoEndings = invertedEffects.of((tr) => {
  const before = tr.startState.field(field, false);
  return before && next(before, tr) !== before ? [setEndings.of(before)] : [];
});

/**
 * The extension that keeps them. `opening()` gives the endings of the text
 * each new state starts with: { text, message }, `message` for an HTTP message,
 * whose head gets CRLF while it has no line break, as in an empty Armory template.
 */
export const lineEndings = (opening) => [
  field.init((state) => {
    const { text, message } = opening();
    const runs = endingsOf(text, state.doc.lines);
    return { runs, message, home: message ? (runs[0]?.[0] ?? CRLF) : LF };
  }),
  undoEndings,
];

/** The endings the document has after `tr`, without making its state. */
export const endingsAfter = (tr) => next(tr.startState.field(field), tr).runs;

/** The state's endings, as `endingsOf` gives them. */
export const endingsIn = (state) => state.field(field).runs;

/** For a transaction that puts in a whole text: its endings (`endingsOf`), in place of those the rule gives. */
export const withEndings = (state, runs) => setEndings.of({ ...state.field(field), runs });

/** The ending of line `number` of the state, undefined for its last line. */
export const endingOf = (state, number) => endingAt(state.field(field).runs, number - 1);

const NEXT = { [CRLF]: LF, [LF]: "\r", "\r": CRLF };

/**
 * The transaction that changes the ending of line `number` to the next of
 * CRLF, LF and CR, as an undo step of its own. Null for the last line.
 */
export function cycleEnding(state, number) {
  const ending = endingOf(state, number);
  if (!ending) return null;
  const runs = splice(state.field(field).runs, number - 1, 1, [[NEXT[ending], 1]]);
  return { effects: withEndings(state, runs), annotations: isolateHistory.of("full"), userEvent: "input.ending" };
}

/** The state's text with its own line endings. */
export const textIn = (state) => textWith(state.doc, state.field(field).runs);

/**
 * Converts a character offset in `text` (which may contain `\r\n` breaks) to
 * the corresponding offset in CodeMirror's `\n`-normalized document.
 */
export function docOffsetOf(text, rawOffset) {
  const limit = Math.max(0, Math.min(rawOffset, text.length));
  let crlfs = 0;
  for (let i = 0; i + 1 < limit; i++) {
    if (text.charCodeAt(i) === 13 && text.charCodeAt(i + 1) === 10) {
      crlfs++;
      i++;
    }
  }
  return limit - crlfs;
}

/** Maps `{ from, to?, insert }` change specs from raw `text` offsets to CodeMirror document offsets. */
export function mapChangesToDoc(text, changes) {
  if (!changes?.length) return [];
  return changes.map((c) => {
    const from = docOffsetOf(text, c.from);
    const to = c.to === undefined ? from : docOffsetOf(text, c.to);
    return { from, to, insert: c.insert ?? "" };
  });
}

/** The text of `doc` with the endings `runs`. */
export function textWith(doc, runs) {
  if (!runs.length || (runs.length === 1 && runs[0][0] === LF)) return doc.toString();
  if (runs.length > MANY_RUNS) {
    const lines = doc.toJSON();
    const parts = [];
    let line = 0;
    for (const [ending, count] of runs) for (let i = 0; i < count; i++) parts.push(lines[line++], ending);
    parts.push(lines[line]);
    return parts.join("");
  }
  let text = "";
  let from = 0;
  let line = 1;
  runs.forEach(([ending, count], i) => {
    line += count;
    const to = i === runs.length - 1 ? doc.length : doc.line(line).from;
    text += doc.sliceString(from, to, ending);
    from = to;
  });
  return text;
}
