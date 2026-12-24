import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { history, isolateHistory, redo, undo } from "@codemirror/commands";
import { cycleEnding, endingOf, endingsIn, endingsOf, lineEndings, textIn } from "./lineEndings.js";

const open = (text, message = true) => EditorState.create({ doc: text, extensions: [history(), lineEndings(() => ({ text, message }))] });
const change = (state, find, insert, message) => {
  const from = state.doc.toString().indexOf(find);
  return state.update({ changes: { from, to: from + find.length, insert }, userEvent: message }).state;
};
const step = (state, command) => {
  let next = state;
  command({ state, dispatch: (tr) => (next = tr.state) });
  return next;
};
const HTTP = "POST / HTTP/1.1\r\nHost: x\r\nA: 1\r\n\r\n";

test("a text that isn't edited comes back as it was, whatever its endings", () => {
  for (const text of ["", "a", "\r", "\r\n\r\n", "a\rb\r\nc\nd\n\r", `${HTTP}a\nb\r\n`, "\n".repeat(900) + "\r\n\n".repeat(900)]) {
    assert.equal(textIn(open(text)), text);
  }
});

test("typing in a line leaves every ending alone", () => {
  assert.equal(textIn(change(open(`${HTTP}{\n}`), "Host: x", "Host: yy")), HTTP.replace("Host: x", "Host: yy") + "{\n}");
  assert.equal(textIn(change(open("A\nB\r\nC\rD\r\n\r\n"), "C", "CC")), "A\nB\r\nCC\rD\r\n\r\n");
});

test("a new head line takes the ending beside it, and a new body line the body's own", () => {
  assert.equal(textIn(change(open(`${HTTP}{}`), "A: 1", "A: 1\nB: 2")), HTTP.replace("A: 1", "A: 1\r\nB: 2") + "{}");
  assert.equal(textIn(change(open(`${HTTP}{}`), "{}", "{\n}")), `${HTTP}{\n}`);
  assert.equal(textIn(change(open(`${HTTP}a\r\nb`), "b", "b\nc")), `${HTTP}a\r\nb\r\nc`);
  assert.equal(textIn(change(open("GET / HTTP/1.1\nHost: x\n\n"), "Host: x", "Host: x\nA: 1")), "GET / HTTP/1.1\nHost: x\nA: 1\n\n");
  // The empty line that ends a head being typed belongs to it.
  assert.equal(textIn(change(open("GET / HTTP/1.1\r\nHost: x"), "Host: x", "Host: x\n\nbody\n")), "GET / HTTP/1.1\r\nHost: x\r\n\r\nbody\n");
});

test("a head pasted over the whole text keeps the head's ending", () => {
  assert.equal(textIn(change(open(`${HTTP}{}`), HTTP.replaceAll("\r", "") + "{}", "GET /b HTTP/1.1\nHost: y\n\na\nb")), "GET /b HTTP/1.1\r\nHost: y\r\n\r\na\nb");
  const state = open(`${HTTP}{}`);
  const empty = state.update({ changes: { from: 0, to: state.doc.length } }).state;
  assert.equal(textIn(empty.update({ changes: { from: 0, insert: "GET / HTTP/1.1\nHost: y\n\n" } }).state), "GET / HTTP/1.1\r\nHost: y\r\n\r\n");
});

test("joining and cutting lines takes only their own endings", () => {
  assert.equal(textIn(change(open("A\nB\r\nC\rD\n\r\n"), "B\nC", "BC")), "A\nBC\rD\n\r\n");
  assert.equal(textIn(change(open("A\nB\r\nC\rD\n\r\n"), "B\n", "")), "A\nC\rD\n\r\n");
});

test("a bare message goes by its own endings", () => {
  assert.equal(textIn(change(open("a\r\n\r\nb", false), "b", "b\nc")), "a\r\n\r\nb\r\nc");
  assert.equal(textIn(change(open("ab", false), "a", "a\n")), "a\nb");
});

test("undo and redo bring back the exact endings", () => {
  const text = "A\nB\r\nC\rD\n\r\nx\ry";
  const joined = change(open(text), "B\nC\nD", "Z");
  const undone = step(joined, undo);
  assert.equal(textIn(undone), text);
  assert.equal(textIn(step(undone, redo)), "A\nZ\n\r\nx\ry");
});

// A text as single characters, each line break one item with its ending.
const itemsOf = (text) => (text.match(/\r\n?|\n|[^\r\n]/g) ?? []).map((value) => ({ value }));
const isBreak = ({ value }) => /[\r\n]/.test(value);
const bytes = (items) => items.map(({ value }) => value).join("");
// Where the body starts: after the first empty line.
const bodyAt = (items) => {
  for (let i = 0; i < items.length; i++) if (isBreak(items[i]) && (i === 0 || isBreak(items[i - 1]))) return i + 1;
  return Infinity;
};

test("over random texts and edits, an untouched ending never changes and a new one follows the rule", () => {
  let seed = 11;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const pick = (all) => all[random(all.length)];
  const piece = (endings, n) => Array.from({ length: random(n) }, () => (random(3) ? pick(["a", "b", ":", "é"]) : pick(endings))).join("");
  for (let round = 0; round < 3000; round++) {
    const endings = pick([["\r\n"], ["\n"], ["\r\n", "\n"], ["\r\n", "\n", "\r"]]);
    const text = piece(endings, 30);
    const home = text.match(/\r\n?|\n/)?.[0] ?? "\r\n";
    let state = open(text);
    let items = itemsOf(text);
    const past = [];
    for (let edit = 0; edit < 6; edit++) {
      if (past.length && !random(4)) {
        state = step(state, undo);
        const undone = items;
        items = past.pop();
        assert.equal(textIn(state), bytes(items));
        const redone = step(state, redo);
        assert.equal(textIn(redone), bytes(undone));
        continue;
      }
      const from = random(items.length + 1);
      const to = Math.min(items.length, from + (random(2) ? random(6) : 0));
      const insert = piece(["\n"], 5);
      if (from === to && !insert) continue;
      const added = itemsOf(insert);
      const now = [...items.slice(0, from), ...added, ...items.slice(to)];
      state = state.update({ changes: { from, to, insert }, annotations: isolateHistory.of("full") }).state;
      past.push(items);

      // What the rule gives each new break, from the breaks that stayed.
      const [bodyBefore, bodyNow] = [bodyAt(items), bodyAt(now)];
      const gone = items.map((item, i) => ({ ...item, i })).slice(from, to).filter(isBreak);
      const goneHead = gone.find(({ i }) => i < bodyBefore)?.value;
      const goneBody = gone.findLast(({ i }) => i >= bodyBefore)?.value;
      const stayed = (list) => list.find((item) => isBreak(item))?.value;
      const before = (start) => stayed(now.slice(start, from).reverse());
      const after = (end) => stayed(now.slice(from + added.length, end));
      added.forEach((item, i) => {
        if (!isBreak(item)) return;
        const inHead = from + i < bodyNow;
        item.value = inHead
          ? (after(bodyNow) ?? before(0) ?? goneHead ?? home)
          : (after(Infinity) ?? (from > bodyNow ? before(bodyNow) : undefined) ?? goneBody ?? "\n");
      });
      items = now;
      assert.equal(textIn(state), bytes(items), `${JSON.stringify(text)}, edit ${edit}`);
      // A "\r" and a "\n" that an edit put side by side are sent as they are,
      // though a new editor would read them as one break.
      if (itemsOf(bytes(items)).length === items.length) assert.deepEqual(endingsIn(state), endingsOf(bytes(items), state.doc.lines));
    }
  }
});

test("undo brings back the exact text however the edits were grouped, and changed in several places at once", () => {
  let seed = 5;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 500; round++) {
    const text = Array.from({ length: 40 }, () => ["a", "b", "\r\n", "\n", "\r"][random(5)]).join("");
    let state = open(text);
    const texts = [];
    for (let edit = 0; edit < 5; edit++) {
      const { length } = state.doc;
      const a = random(length + 1);
      const b = a + random(length - a + 1);
      const c = b + random(length - b + 1);
      state = state.update({ changes: [{ from: a, to: b, insert: "x\ny".slice(random(3)) }, { from: c, insert: "\n" }], userEvent: "input.type" }).state;
      texts.push(textIn(state));
    }
    let undone = state;
    for (let i = 0; i < 6; i++) undone = step(undone, undo);
    assert.equal(textIn(undone), text);
    for (let i = 0; i < 6; i++) undone = step(undone, redo);
    assert.equal(textIn(undone), texts.at(-1));
  }
});

test("one ending changes from CRLF to LF to CR and round again, each an undo step of its own", () => {
  const text = "A\r\nB\r\nC\n\r\n";
  let state = open(text);
  const cycle = (line) => (state = state.update(cycleEnding(state, line)).state);
  assert.equal(endingOf(state, 2), "\r\n");
  assert.equal(textIn(cycle(2)), "A\r\nB\nC\n\r\n");
  assert.equal(textIn(cycle(2)), "A\r\nB\rC\n\r\n");
  assert.equal(textIn(cycle(2)), text);
  assert.equal(textIn(cycle(4)), "A\r\nB\r\nC\n\n");
  state = step(state, undo);
  assert.equal(textIn(state), text);
  assert.equal(textIn((state = step(state, undo))), "A\r\nB\rC\n\r\n");
  assert.equal(textIn(step(state, redo)), text);
});

test("the last line has no ending to change", () => {
  const state = open("A\r\nB");
  assert.equal(endingOf(state, 2), undefined);
  assert.equal(cycleEnding(state, 2), null);
});

test("a changed ending stays through later typing, and undo takes back each in turn", () => {
  let state = open(HTTP);
  state = state.update(cycleEnding(state, 1)).state;
  state = change(state, "x", "xy", "input.type");
  assert.equal(textIn(state), "POST / HTTP/1.1\nHost: xy\r\nA: 1\r\n\r\n");
  state = step(state, undo);
  assert.equal(textIn(state), HTTP.replace("\r\n", "\n"));
  assert.equal(textIn(step(state, undo)), HTTP);
});
