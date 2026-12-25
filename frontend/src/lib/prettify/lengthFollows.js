// Keeps an HTTP message's Content-Length right while its body is typed in, as
// Prettify does (contentLength.js): only one that was right before the edit
// follows, so a wrong one that is there on purpose stays. Marasi corrects the
// field itself for HTTP/1.1 but sends HTTP/2's as it is written.
//
// The body is counted once, and then only what an edit changes, so typing in a
// large one stays quick.
import { EditorState, StateEffect, StateField } from "@codemirror/state";
import { byteLength, declaredLength } from "./contentLength.js";
import { endingsAfter, endingsIn } from "./lineEndings.js";

// What the state holds: { from, to, digits, body, breaks, chars }: where the
// field's digits are, where the body starts, the number of line breaks up to
// the body, and the body's bytes with each line break as one. Null when no
// field could follow.
const setLength = StateEffect.define();

/** The bytes of the line breaks past `skip` that go beyond one each. */
function extraBytes(runs, skip) {
  let extra = 0;
  for (const [ending, count] of runs) {
    extra += (ending.length - 1) * Math.max(0, count - skip);
    skip = Math.max(0, skip - count);
  }
  return extra;
}

// The head's part of the value, { from, to, digits, body, breaks }, or null.
function readHead(doc, runs) {
  let head = "";
  let run = 0;
  let left = runs[0]?.[1] ?? 0;
  let breaks = 0;
  for (const line of doc.iterLines()) {
    if (++breaks === doc.lines) return null; // No empty line, so no body.
    while (!left && run < runs.length - 1) left = runs[++run][1];
    left--;
    head += line + (runs[run]?.[0] ?? "\n");
    if (!line) break;
  }
  const declared = declaredLength(head);
  if (!declared) return null;
  // In the document, each line break before it is one character.
  const from = head.slice(0, declared.at).replace(/\r\n/g, "\n").length;
  return { from, to: from + declared.digits.length, digits: declared.digits, body: doc.line(breaks).to + 1, breaks };
}

function read(doc, runs) {
  const head = readHead(doc, runs);
  return head && { ...head, chars: byteLength(doc.sliceString(head.body)) };
}

const isRight = (value, runs) => value.digits === String(value.chars + extraBytes(runs, value.breaks));

// How many bytes the changes of `tr` past `body` add. One character more on
// each side is counted before and after, for half a surrogate pair there.
function added(tr, body) {
  let bytes = 0;
  const count = (doc, from, to) => byteLength(doc.sliceString(Math.max(0, from - 1), Math.min(doc.length, to + 1)));
  tr.changes.iterChanges((fromA, toA, fromB, toB) => {
    if (fromA >= body) bytes += count(tr.newDoc, fromB, toB) - count(tr.startState.doc, fromA, toA);
  });
  return bytes;
}

function next(value, tr) {
  const given = tr.effects.find((effect) => effect.is(setLength));
  if (given) return given.value;
  if (!tr.docChanged) return value;
  const head = readHead(tr.newDoc, endingsAfter(tr));
  if (!head) return null;
  if (!value) return read(tr.newDoc, endingsAfter(tr));
  // An edit that leaves the body's start where it was adds to the count.
  let crosses = false;
  tr.changes.iterChanges((fromA, toA) => (crosses ||= fromA < value.body && toA >= value.body));
  const kept = !crosses && head.body === tr.changes.mapPos(value.body, -1);
  return kept ? { ...head, chars: value.chars + added(tr, value.body) } : read(tr.newDoc, endingsAfter(tr));
}

/**
 * The extension. `follows()` says whether the text of a new state is one to do
 * this for. While `active()` is false the field stays as typed, and the count
 * goes on.
 */
export function lengthFollows(follows, active = () => true) {
  const field = StateField.define({ create: (state) => (follows() ? read(state.doc, endingsIn(state)) : null), update: (value, tr) => (follows() ? next(value, tr) : null) });
  const follow = EditorState.transactionFilter.of((tr) => {
    const value = tr.docChanged && active() ? tr.startState.field(field, false) : null;
    if (!value || !isRight(value, endingsIn(tr.startState))) return tr;
    let inBody = true;
    tr.changes.iterChanges((fromA) => (inBody &&= fromA >= value.body));
    if (!inBody) return tr;
    const chars = value.chars + added(tr, value.body);
    const digits = String(chars + extraBytes(endingsAfter(tr), value.breaks));
    if (digits === value.digits) return tr;
    const longer = digits.length - value.digits.length;
    const now = { ...value, to: value.to + longer, digits, body: value.body + longer, chars };
    return [tr, { changes: { from: value.from, to: value.to, insert: digits }, effects: setLength.of(now), sequential: true }];
  });
  return [field, follow];
}
