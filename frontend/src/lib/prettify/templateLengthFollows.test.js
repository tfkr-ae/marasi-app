import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { history, redo, undo } from "@codemirror/commands";
import { templateBody } from "../armory/templateBody.js";
import { lineEndings, textIn } from "./lineEndings.js";
import { fallbackLength } from "./template.js";
import { templateLengthFollows } from "./templateLengthFollows.js";

const open = (text, follows = true) =>
  EditorState.create({ doc: text, extensions: [history(), lineEndings(() => ({ text, message: true })), templateLengthFollows(() => follows, templateBody)] });
const change = (state, find, insert) => {
  const from = state.doc.toString().indexOf(find);
  assert.ok(from >= 0, `no ${find}`);
  return state.update({ changes: { from, to: from + find.length, insert }, selection: { anchor: from + insert.length }, userEvent: "input.type" }).state;
};
const step = (state, command) => {
  let next = state;
  command({ state, dispatch: (tr) => (next = tr.state) });
  return next;
};
const request = (length, body, ...fields) => ["POST /@@a@@ HTTP/2", ":authority: x", `content-length: ${length}`, ...fields, "", body].join("\r\n");

test("the bytes of a body are those Marasi sends with every payload at its fallback", () => {
  for (const [body, length] of [
    ["", 0], ["é", 2], ["a\r\nb", 4], ["@@Al@@", 2], ["@@@@", 0], ["a\\@b\\\\", 4], ["@@a\\@@@", 2],
    ["@@é@@.upper()", 2], ["@@ß@@.upper()", 2], ["@@ a @@.trim()", 1], ["@@abc@@.base64()", 4], ["@@é@@.hex()", 4], ["@@a@@.sha256()", 64],
    ["@@a b+é@@.urlencode()", 12], ["@@a b+é@@.pathescape()", 12], ["@@a@@.hex().base64()", 4],
    ["{{uuid}}", 36], ["{{`{{`}}", 2], ['{{"ab"}}', 2], ['{{.Payload 0 "abc" | hex}}', 6],
    // Marasi refuses these, or what they send can't be told.
    ["@@Al", 4], ["{{", 2], ["{{}}", 4],
  ]) assert.equal(fallbackLength(body), length, body);
});

test("a length right for the fallbacks follows what is typed, and a marker put around it, in the same step", () => {
  const start = request(13, '{"name":"Al"}');
  let state = change(open(start), "Al", "Alexander");
  assert.equal(textIn(state), request(20, '{"name":"Alexander"}'));
  assert.equal(textIn(step(state, undo)), start);
  assert.equal(textIn(step(step(state, undo), redo)), request(20, '{"name":"Alexander"}'));
  // Typed one mark after the other.
  state = change(state, "Alexander", "@@Alexander");
  state = change(state, "Alexander", "Alexander@@");
  assert.equal(textIn(state), request(20, '{"name":"@@Alexander@@"}'));
  assert.equal(textIn(change(state, "Alexander", "é")), request(13, '{"name":"@@é@@"}'));
  assert.equal(textIn(change(change(open(start), '"Al"', '"{{}}"'), "{{}}", "{{uuid}}")), request(47, '{"name":"{{uuid}}"}'));
});

test("the cursor stays with what was typed when the length gets longer", () => {
  const state = change(open(request(9, "123456789")), "789", "7890");
  assert.equal(state.selection.main.head, state.doc.length);
});

test("a length that may be wrong on purpose stays, as does one in the head being typed", () => {
  for (const text of [
    request(9, '{"name":"@@Al@@"}'), request("@@13@@", '{"name":"Al"}'), request("1@@3@@", '{"name":"Al"}'), request("013", '{"name":"Al"}'),
    request(13, '{"name":"Al"}', "content-length: 13"), request(13, '{"name":"Al"}', "transfer-encoding: x"), request(13, '{"name":"Al"}', "@@content-length@@: 1"),
    request(13, '{"name":"Al"}', "{{if .X}}", "b: c{{end}}"), "POST / HTTP/2\r\nhost: @@x@@\r\n\r\nAl",
  ]) assert.equal(textIn(change(open(text), "Al", "Alexander")), text.replace("Al", "Alexander"));
  const text = request(2, "Al", "a: 1");
  assert.equal(textIn(change(open(text), "a: 1", "a: 100")), text.replace("a: 1", "a: 100"));
  assert.equal(textIn(change(open(text, false), "Al", "Alex")), text.replace("Al", "Alex"));
});
