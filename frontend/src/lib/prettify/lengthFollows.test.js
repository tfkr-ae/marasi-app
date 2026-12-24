import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { history, redo, undo } from "@codemirror/commands";
import { byteLength, declaredLength } from "./contentLength.js";
import { lengthFollows } from "./lengthFollows.js";
import { cycleEnding, lineEndings, textIn } from "./lineEndings.js";

const open = (text, follows = true) =>
  EditorState.create({ doc: text, extensions: [history(), lineEndings(() => ({ text, message: true })), lengthFollows(() => follows)] });
const change = (state, find, insert, spec = {}) => {
  const from = state.doc.toString().indexOf(find);
  assert.ok(from >= 0, `no ${find}`);
  return state.update({ changes: { from, to: from + find.length, insert }, userEvent: "input.type", ...spec }).state;
};
const step = (state, command) => {
  let next = state;
  command({ state, dispatch: (tr) => (next = tr.state) });
  return next;
};
const request = (length, body, version = "HTTP/2") => `POST / ${version}\r\nhost: x\r\ncontent-length: ${length}\r\na: 1\r\n\r\n${body}`;

test("a right length follows what is typed in the body, in the same step", () => {
  let state = open(request(13, '{"name":"Al"}'));
  state = change(state, "Al", "Alexander");
  assert.equal(textIn(state), request(20, '{"name":"Alexander"}'));
  assert.equal(textIn(step(state, undo)), request(13, '{"name":"Al"}'));
  assert.equal(textIn(step(step(state, undo), redo)), request(20, '{"name":"Alexander"}'));
  // One digit less, and on from there.
  assert.equal(textIn(change(state, '{"name":"Alexander"}', "abc")), request(3, "abc"));
  assert.equal(textIn(change(change(state, '{"name":"Alexander"}', ""), "a: 1\n\n", "a: 1\n\nx")), request(0, "x"));
  assert.equal(textIn(change(open(request(9, "123456789")), "789", "789 é", { userEvent: "input.paste" })), request(12, "123456789 é"));
});

test("it counts bytes: UTF-8, and the body's own line endings", () => {
  assert.equal(textIn(change(open(request(1, "Q")), "Q", "aاé😀")), request(9, "aاé😀"));
  assert.equal(textIn(change(open(request(4, "a\r\nb")), "b", "b\nc")), request(7, "a\r\nb\r\nc"));
  assert.equal(textIn(change(open(request(3, "a\nb")), "b", "b\nc")), request(5, "a\nb\nc"));
  assert.equal(textIn(change(open(request(4, "a\r\nb")), "a\nb", "ab")), request(2, "ab"));
  // Half of a surrogate pair is taken away, and put back.
  let state = open(request(4, "😀"));
  const at = state.doc.length;
  state = state.update({ changes: { from: at - 1, to: at } }).state;
  assert.equal(declaredLength(textIn(state)).digits, "3");
  assert.equal(textIn(state.update({ changes: { from: at - 1, insert: "\ude00" } }).state), request(4, "😀"));
});

test("a length that is wrong, or may be there on purpose, stays", () => {
  for (const text of [request(12, '{"name":"Al"}'), request("013", '{"name":"Al"}'), request("13\r\ncontent-length: 13", '{"name":"Al"}'), request("13\r\ntransfer-encoding: chunked", '{"name":"Al"}'), "POST / HTTP/2\r\nhost: x\r\n\r\nAl"])
    assert.equal(textIn(change(open(text), "Al", "Alexander")), text.replace("Al", "Alexander"));
});

test("only typing in the body moves it", () => {
  const text = request(2, "Al");
  assert.equal(textIn(change(open(text), "a: 1", "a: 100")), text.replace("a: 1", "a: 100"));
  // Typed in the field, it is what was typed; once it is right, it follows again.
  let state = change(open(text), "length: 2", "length: 9");
  assert.equal(textIn((state = change(state, "Al", "Ale"))), request(9, "Ale"));
  state = change(state, "length: 9", "length: 3");
  assert.equal(textIn(change(state, "Ale", "Alex")), request(4, "Alex"));
  // A whole request pasted over this one keeps what it says.
  const pasted = "PUT /b HTTP/2\nhost: y\ncontent-length: 7\n\nabc";
  assert.equal(textIn(change(open(text), text.replaceAll("\r", ""), pasted)), pasted.replace(/\n/g, (_, at) => (at < pasted.indexOf("abc") ? "\r\n" : "\n")));
});

test("a text it isn't asked to do this for stays as typed", () => {
  assert.equal(textIn(change(open(request(2, "Al"), false), "Al", "Alex")), request(2, "Alex"));
});

test("whatever is edited, a right length stays right and any other as it was", () => {
  let seed = 5;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const pick = (all) => all[next(all.length)];
  const some = (all, n) => Array.from({ length: next(n + 1) }, () => pick(all)).join("");
  const LINES = ["a: 1", "b: é", "content-length: 1", "Content-Length:\t7", "transfer-encoding: x", " folded", "x-content-length: 3"];
  const BODY = ["a", "é", "ا", "😀", "\n", "\r\n", "\r", "1", "\n\n"];
  const INSERT = ["a", "é", "ا", "😀", "\n", "12", "\n\n", "content-length: 2\n"];
  const parts = (raw) => {
    const blank = /(?:\r\n|\r(?!\n)|\n){2}/.exec(raw);
    const at = blank ? blank.index + blank[0].length : raw.length;
    return blank ? { head: raw.slice(0, at), body: raw.slice(at) } : null;
  };
  let followed = 0;
  for (let round = 0; round < 6000; round++) {
    const end = pick(["\r\n", "\n"]);
    const body = some(BODY, 8);
    const lines = ["P / HTTP/2", ...Array.from({ length: next(3) }, () => pick(LINES)), ...(next(4) ? [`content-length: ${next(5) ? byteLength(body) : next(20)}`] : [])];
    let state = open(lines.join(end) + end + end + body);
    for (let edits = 0; edits < 5; edits++) {
      const before = textIn(state);
      const { doc } = state;
      const old = parts(before);
      const bodyFrom = old ? doc.length - old.body.replace(/\r\n?/g, "\n").length : Infinity;
      const inBody = old && next(4);
      const from = inBody ? bodyFrom + next(doc.length - bodyFrom + 1) : next(doc.length + 1);
      const to = Math.min(doc.length, from + next(4));
      state = state.update({ changes: { from, to, insert: some(INSERT, 3) } }).state;
      const after = textIn(state);
      // One that starts with an empty line has no head, and a bare CR there
      // makes one line break with an LF typed after it.
      if (!old || from < bodyFrom || /^[\r\n]|\r(?!\n)/.test(old.head)) continue;
      const was = declaredLength(old.head);
      const right = was && was.digits === String(byteLength(old.body));
      const now = parts(after);
      if (!right) assert.equal(now.head, old.head, JSON.stringify([before, after]));
      else {
        followed++;
        assert.equal(declaredLength(now.head).digits, String(byteLength(now.body)), JSON.stringify([before, after]));
        assert.equal(now.head.replace(/\d+/g, "#"), old.head.replace(/\d+/g, "#"));
      }
    }
  }
  assert.ok(followed > 2000, `${followed} followed`);
});

test("paused, the length stays as typed; resumed, only a right one follows again", () => {
  let active = false;
  const text = request(2, "Al");
  let state = EditorState.create({
    doc: text,
    extensions: [history(), lineEndings(() => ({ text, message: true })), lengthFollows(() => true, () => active)],
  });
  state = change(state, "Al", "Alex");
  assert.equal(textIn(state), request(2, "Alex"));
  active = true;
  assert.equal(textIn(change(state, "Alex", "Alexa")), request(2, "Alexa"), "wrong on purpose");
  // It kept count while it was paused.
  state = change(state, "length: 2", "length: 4");
  assert.equal(textIn(change(state, "Alex", "Alexander")), request(9, "Alexander"));
});

test("a changed line ending in the body counts for the length that follows", () => {
  let state = open(request(4, "a\r\nb"));
  state = state.update(cycleEnding(state, 6)).state;
  assert.equal(textIn(state), request(4, "a\nb"), "changing it is no typing");
  state = change(state, "length: 4", "length: 3");
  assert.equal(textIn(change(state, "b", "bc")), request(4, "a\nbc"));
});
