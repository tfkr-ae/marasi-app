import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, redo, undo } from "@codemirror/commands";
import { CompletionContext } from "@codemirror/autocomplete";
import {
  armoryMarkerWrap,
  armoryPreviewHighlight,
  mapRangesToDoc,
  setPreviewHighlights,
} from "./templateEditor.js";
import {
  analyzeTemplate,
  buildAddChanges,
  buildClearChanges,
  buildToggleChanges,
} from "./templateParameters.js";
import { armoryCompletionSource } from "../autocomplete/armory.js";
import { templateBody } from "./templateBody.js";
import { createEditableText } from "../prettify/editableText.js";
import { lineEndings } from "../prettify/lineEndings.js";
import { templateLengthFollows } from "../prettify/templateLengthFollows.js";

function createState(doc, selection, extra = []) {
  return EditorState.create({
    doc,
    selection,
    extensions: [EditorState.allowMultipleSelections.of(true), history(), armoryMarkerWrap, ...extra],
  });
}

function typeText(state, text, userEvent = "input.type") {
  return state.update(state.replaceSelection(text), { userEvent, scrollIntoView: true }).state;
}

function pasteText(state, text) {
  return typeText(state, text, "input.paste");
}

function runCommand(state, command) {
  let next = state;
  command({
    state,
    dispatch(tr) {
      next = tr.state;
    },
  });
  return next;
}

test("typing @@ over a highlighted selection wraps it and puts the cursor after the closing @@", () => {
  const doc = 'POST /api/users/42 HTTP/1.1\n\n{"user": "admin"}';
  const from = doc.indexOf("admin");
  const to = from + "admin".length;
  let state = createState(doc, EditorSelection.single(from, to));

  // First @ prepends @ while keeping the highlight intact.
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), 'POST /api/users/42 HTTP/1.1\n\n{"user": "@admin"}');
  assert.equal(state.selection.main.from, from + 1);
  assert.equal(state.selection.main.to, to + 1);

  // Second @ finishes the wrap and puts the cursor immediately after @@.
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), 'POST /api/users/42 HTTP/1.1\n\n{"user": "@@admin@@"}');
  assert.equal(state.selection.main.empty, true);
  assert.equal(state.selection.main.head, to + 4);

  // Typing `.` immediately after wrapping triggers Armory chain completions.
  state = typeText(state, ".");
  const completion = armoryCompletionSource(new CompletionContext(state, state.selection.main.head, false));
  assert.ok(completion);
  assert.ok(completion.options.some((opt) => opt.label === "base64"));
});

test("right-to-left selection preserves direction on first @ and wraps on second @", () => {
  const doc = "GET /users/admin HTTP/1.1";
  const from = doc.indexOf("admin");
  const to = from + "admin".length;
  let state = createState(doc, EditorSelection.single(to, from));

  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /users/@admin HTTP/1.1");
  assert.equal(state.selection.main.anchor, to + 1);
  assert.equal(state.selection.main.head, from + 1);

  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /users/@@admin@@ HTTP/1.1");
  assert.equal(state.selection.main.empty, true);
  assert.equal(state.selection.main.head, to + 4);
});

test("typing @ then another character replaces the selection normally without leaving a trailing @", () => {
  const doc = '{"author": "someone"}';
  const from = doc.indexOf("someone");
  const to = from + "someone".length;
  let state = createState(doc, EditorSelection.single(from, to));

  state = typeText(state, "@");
  state = typeText(state, "a");
  state = typeText(state, "l");
  state = typeText(state, "i");
  state = typeText(state, "c");
  state = typeText(state, "e");
  assert.equal(state.doc.toString(), '{"author": "@alice"}');
});

test("an existing @ immediately before the selection is not treated as the first half of @@", () => {
  const doc = "email=user@example.com";
  const from = doc.indexOf("example.com");
  const to = from + "example.com".length;
  let state = createState(doc, EditorSelection.single(from, to));

  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "email=user@@example.com");
  assert.equal(state.selection.main.from, from + 1);
  assert.equal(state.selection.main.to, to + 1);

  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "email=user@@@example.com@@");
  assert.equal(state.selection.main.head, to + 4);
});

test("changing the selection after the first @ cancels the pending wrap", () => {
  const doc = "GET /foo/bar HTTP/1.1";
  let state = createState(doc, EditorSelection.single(5, 8));

  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /@foo/bar HTTP/1.1");

  // Re-select the same range explicitly: pending state must reset.
  state = state.update({ selection: EditorSelection.single(6, 9) }).state;
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /@@foo/bar HTTP/1.1");
  assert.equal(state.selection.main.from, 7);
  assert.equal(state.selection.main.to, 10);

  // Typing one more @ now completes the wrap around foo.
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /@@@foo@@/bar HTTP/1.1");
});

test("pasting @@ wraps the selection, while pasting a single @ or other text replaces it", () => {
  const doc = "GET /users/42 HTTP/1.1";
  const from = doc.indexOf("42");
  const to = from + 2;

  const wrapped = pasteText(createState(doc, EditorSelection.single(from, to)), "@@");
  assert.equal(wrapped.doc.toString(), "GET /users/@@42@@ HTTP/1.1");
  assert.equal(wrapped.selection.main.empty, true);
  assert.equal(wrapped.selection.main.head, to + 4);

  const single = pasteText(createState(doc, EditorSelection.single(from, to)), "@");
  assert.equal(single.doc.toString(), "GET /users/@ HTTP/1.1");

  const fullMarker = pasteText(createState(doc, EditorSelection.single(from, to)), "@@99@@");
  assert.equal(fullMarker.doc.toString(), "GET /users/@@99@@ HTTP/1.1");
});

test("empty selection inserts @ and @@ literally without wrapping", () => {
  const doc = "GET /users/42 HTTP/1.1";
  let state = createState(doc, EditorSelection.cursor(11));

  state = typeText(state, "@");
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /users/@@42 HTTP/1.1");
  assert.equal(state.selection.main.head, 13);
});

test("multiple non-empty selections wrap together on typed or pasted @@", () => {
  const doc = "GET /foo?a=foo HTTP/1.1";
  const selection = EditorSelection.create([EditorSelection.range(5, 8), EditorSelection.range(11, 14)]);

  let typed = createState(doc, selection);
  typed = typeText(typed, "@");
  assert.equal(typed.doc.toString(), "GET /@foo?a=@foo HTTP/1.1");
  typed = typeText(typed, "@");
  assert.equal(typed.doc.toString(), "GET /@@foo@@?a=@@foo@@ HTTP/1.1");
  assert.deepEqual(
    typed.selection.ranges.map((r) => [r.anchor, r.head]),
    [
      [12, 12],
      [22, 22],
    ],
  );

  const pasted = pasteText(createState(doc, selection), "@@");
  assert.equal(pasted.doc.toString(), "GET /@@foo@@?a=@@foo@@ HTTP/1.1");
  assert.deepEqual(
    pasted.selection.ranges.map((r) => [r.anchor, r.head]),
    [
      [12, 12],
      [22, 22],
    ],
  );
});

test("mixed empty and non-empty selections fall back to normal replacement", () => {
  const doc = "GET /foo?a=bar HTTP/1.1";
  const selection = EditorSelection.create([EditorSelection.range(5, 8), EditorSelection.cursor(14)]);
  const next = typeText(createState(doc, selection), "@");
  assert.equal(next.doc.toString(), "GET /@?a=bar@ HTTP/1.1");
});

test("multiline selections and selections containing @ wrap intact", () => {
  const doc = "POST /x HTTP/1.1\n\nline1\nuser@host";
  const from = doc.indexOf("line1");
  let state = createState(doc, EditorSelection.single(from, doc.length));

  state = typeText(state, "@");
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "POST /x HTTP/1.1\n\n@@line1\nuser@host@@");
  assert.equal(state.selection.main.head, doc.length + 4);
});

test("undo and redo work cleanly across both steps and clear pending state", () => {
  const doc = "GET /admin HTTP/1.1";
  let state = createState(doc, EditorSelection.single(5, 10));

  // Undo after the first @ restores original selection and clears pending state.
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /@admin HTTP/1.1");
  state = runCommand(state, undo);
  assert.equal(state.doc.toString(), doc);
  assert.equal(state.selection.main.from, 5);
  assert.equal(state.selection.main.to, 10);

  // Typing @@ again starts fresh and wraps cleanly, then undo/redo round-trip.
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /@admin HTTP/1.1");
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), "GET /@@admin@@ HTTP/1.1");

  state = runCommand(state, undo);
  assert.equal(state.doc.toString(), doc);
  state = runCommand(state, redo);
  assert.equal(state.doc.toString(), "GET /@@admin@@ HTTP/1.1");
});

test("IME composition and programmatic edits are left untouched", () => {
  const doc = "GET /admin HTTP/1.1";
  const composed = typeText(createState(doc, EditorSelection.single(5, 10)), "@", "input.type.compose");
  assert.equal(composed.doc.toString(), "GET /@ HTTP/1.1");

  const programmatic = createState(doc, EditorSelection.single(5, 10)).update({
    changes: { from: 5, to: 10, insert: "@@" },
  }).state;
  assert.equal(programmatic.doc.toString(), "GET /@@ HTTP/1.1");
});

test("typing or pasting @@ over selected body text wraps intact when templateLengthFollows is active", () => {
  // Exact EditableText.svelte order: armoryMarkerWrap before pane.extension (lineEndings + templateLengthFollows).
  const withLength = (doc, selection) =>
    createState(doc, selection, [
      lineEndings(() => ({ text: doc, message: true })),
      templateLengthFollows(() => true, templateBody),
    ]);

  // Exact Content-Length: 16 matching {"user":"admin"}
  const doc = 'POST /api HTTP/1.1\nContent-Length: 16\n\n{"user":"admin"}';
  const from = doc.indexOf("admin");
  let state = withLength(doc, EditorSelection.single(from, from + "admin".length));
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), 'POST /api HTTP/1.1\nContent-Length: 17\n\n{"user":"@admin"}');
  state = typeText(state, "@");
  assert.equal(state.doc.toString(), 'POST /api HTTP/1.1\nContent-Length: 16\n\n{"user":"@@admin@@"}');
  assert.equal(state.selection.main.empty, true);
  assert.equal(state.doc.sliceString(state.selection.main.head - 9, state.selection.main.head), "@@admin@@");

  // Digit-count shift: Content-Length: 9 -> 10 on first @ must still keep pending wrap aligned for second @.
  const shortDoc = 'POST /api HTTP/1.1\nContent-Length: 9\n\n{"u":"a"}';
  const aPos = shortDoc.lastIndexOf("a");
  let shortState = withLength(shortDoc, EditorSelection.single(aPos, aPos + 1));
  shortState = typeText(shortState, "@");
  assert.equal(shortState.doc.toString(), 'POST /api HTTP/1.1\nContent-Length: 10\n\n{"u":"@a"}');
  shortState = typeText(shortState, "@");
  assert.equal(shortState.doc.toString(), 'POST /api HTTP/1.1\nContent-Length: 9\n\n{"u":"@@a@@"}');
  assert.equal(shortState.selection.main.empty, true);
  assert.equal(shortState.doc.sliceString(shortState.selection.main.head - 5, shortState.selection.main.head), "@@a@@");

  // Pasting @@ with exact Content-Length also wraps intact.
  const pasted = pasteText(withLength(doc, EditorSelection.single(from, from + "admin".length)), "@@");
  assert.equal(pasted.doc.toString(), 'POST /api HTTP/1.1\nContent-Length: 16\n\n{"user":"@@admin@@"}');
});

function createEditableView(doc) {
  let latest = doc;
  const pane = createEditableText({
    bodyOf: (text) => templateBody(text, ""),
    followLength: (follows) => templateLengthFollows(follows, (text) => templateBody(text, "")),
    onChange(text) {
      latest = text;
    },
  });
  pane.load({ id: "t1", text: doc });
  const state = EditorState.create({
    doc,
    extensions: [history(), armoryMarkerWrap, armoryPreviewHighlight, pane.extension],
  });
  const view = {
    state,
    dispatch: (spec) => {
      const startState = view.state;
      const tr = spec.state ? spec : startState.update(spec);
      view.state = tr.state;
      const update = { startState, state: tr.state, docChanged: tr.docChanged, transactions: [tr] };
      for (const listener of tr.state.facet(EditorView.updateListener)) listener(update);
    },
  };
  pane.opened(view);
  return {
    pane,
    view,
    text: () => latest,
    undo: () => undo(view),
    redo: () => redo(view),
  };
}

test("applyChanges executes auto-mark, single toggle, and clear as single undo steps preserving CRLF and Content-Length", () => {
  const start = [
    "POST /api?q=1&empty= HTTP/1.1",
    "Host: app.example",
    "Cookie: sid=abc; pref=dark",
    "Content-Type: application/json",
    "Content-Length: 19",
    "",
    '{"user":"@@admin@@.base64()"}',
  ].join("\r\n");

  const ed = createEditableView(start);

  // 1. Add all unmarked values (query + cookies) in a single undo step; existing marker stays intact.
  const allValues = analyzeTemplate(ed.text()).categories.filter((c) => c.isValue).flatMap((c) => c.items);
  ed.pane.applyChanges(buildAddChanges(ed.text(), allValues));
  const afterAdd = [
    "POST /api?q=@@1@@&empty=@@@@ HTTP/1.1",
    "Host: app.example",
    "Cookie: sid=@@abc@@; pref=@@dark@@",
    "Content-Type: application/json",
    "Content-Length: 19",
    "",
    '{"user":"@@admin@@.base64()"}',
  ].join("\r\n");
  assert.equal(ed.text(), afterAdd);

  // Single undo reverts all four added markers at once.
  ed.undo();
  assert.equal(ed.text(), start);
  ed.redo();
  assert.equal(ed.text(), afterAdd);

  // 2. Toggle a single cookie off in one step.
  const sid = analyzeTemplate(ed.text()).params.find((p) => p.category === "cookie-values" && p.name === "sid");
  ed.pane.applyChanges(buildToggleChanges(ed.text(), sid));
  assert.ok(ed.text().includes("Cookie: sid=abc; pref=@@dark@@"));

  // 3. Clear all @@...@@ markers across head AND body in one step:
  //    body fallback length drops from 19 (YWRtaW4=) to 16 (admin), so Content-Length updates to 16.
  ed.pane.applyChanges(buildClearChanges(ed.text()));
  const afterClear = [
    "POST /api?q=1&empty= HTTP/1.1",
    "Host: app.example",
    "Cookie: sid=abc; pref=dark",
    "Content-Type: application/json",
    "Content-Length: 16",
    "",
    '{"user":"admin"}',
  ].join("\r\n");
  assert.equal(ed.text(), afterClear);

  // Single undo restores all markers AND Content-Length: 19 together.
  ed.undo();
  assert.ok(ed.text().includes("Content-Length: 19\r\n"));
  assert.ok(ed.text().includes('{"user":"@@admin@@.base64()"}'));
  assert.ok(ed.text().includes("POST /api?q=@@1@@&empty=@@@@ HTTP/1.1"));
});

test("armoryPreviewHighlight maps CRLF ranges to CodeMirror doc decorations including empty spans", () => {
  const doc = [
    "GET /x?empty=&a=1 HTTP/1.1",
    "Host: app.example",
    "Cookie: sid=abc",
    "",
    "",
  ].join("\r\n");

  const analysis = analyzeTemplate(doc);
  const emptyParam = analysis.params.find((p) => p.category === "query-values" && p.name === "empty");
  const cookieParam = analysis.params.find((p) => p.category === "cookie-values" && p.name === "sid");

  const ed = createEditableView(doc);
  const mapped = mapRangesToDoc(doc, [
    { from: cookieParam.rawFrom, to: cookieParam.rawTo, kind: "focus" },
    { from: emptyParam.rawFrom, to: emptyParam.rawTo, kind: "add" },
  ]);
  assert.equal(ed.view.state.doc.sliceString(mapped[1].from, mapped[1].to), "abc");

  ed.view.dispatch({ effects: setPreviewHighlights.of(mapped) });
  const decos = ed.view.state.facet(EditorView.decorations).flatMap((d) => {
    const set = typeof d === "function" ? d(ed.view) : d;
    const out = [];
    set.between(0, ed.view.state.doc.length, (from, to, val) => {
      out.push({ from, to, cls: val.spec.class ?? (val.spec.widget ? "widget" : "") });
    });
    return out;
  });
  assert.equal(decos.length, 2);
  assert.equal(decos[0].from, decos[0].to);
  assert.equal(decos[0].cls, "widget");
  assert.equal(ed.view.state.doc.sliceString(decos[1].from, decos[1].to), "abc");
  assert.equal(decos[1].cls, "cm-armory-preview-focus");
});
