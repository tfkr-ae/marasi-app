import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree, syntaxTreeAvailable } from "@codemirror/language";
import { httpHighlighting } from "./httpHighlight.js";
import { parseShown } from "./shortParses.js";

const head = "HTTP/1.1 200 OK\nContent-Type: text/javascript\n\n";
const script = "function add(a, b) {\n  return a + b * 2;\n}\n".repeat(6000);

// On a starved machine CodeMirror can run out of time while it makes a state
// and count the whole text as parsed when only its start is, so try again.
function unparsed(doc) {
  for (;;) {
    const state = EditorState.create({ doc, extensions: httpHighlighting({ mode: "enabled" }) });
    if (!syntaxTreeAvailable(state, 100_000)) return state;
  }
}

// What parseShown uses of an editor's view.
const viewOf = (doc, to) => ({
  state: unparsed(doc),
  viewport: { from: 0, to },
  dispatch(spec) {
    this.state = this.state.update(spec).state;
  },
});

test("the shown text and what follows it end up parsed, with other work running in between", async () => {
  const view = viewOf(head + script, 2000);
  let turns = 0;
  const other = setInterval(() => turns++, 0);
  await parseShown(view, { slice: 2 });
  clearInterval(other);
  assert.ok(turns > 0, "nothing else ran");
  assert.ok(syntaxTreeAvailable(view.state, 100_000));
  let functions = 0;
  syntaxTree(view.state).iterate({ to: 90_000, enter: (node) => void (node.name === "FunctionDeclaration" && functions++) });
  assert.ok(functions > 1500, `the editor's tree has ${functions} functions`);
});

test("a parse that finished without the editor's state hearing of it is put there", async () => {
  const view = viewOf(head + script, 2000);
  assert.ok(ensureSyntaxTree(view.state, 102_000, 60_000));
  const finished = ensureSyntaxTree(view.state, 102_000);
  // Not assert.equal, which takes minutes to print two trees that differ.
  assert.ok(syntaxTree(view.state) !== finished);
  await parseShown(view);
  assert.ok(syntaxTree(view.state) === finished, "the editor has the old tree");
});

test("it stops when told to, and leaves an editor without a language alone", async () => {
  const view = viewOf(head + script, 2000);
  const controller = new AbortController();
  const parsing = parseShown(view, { slice: 1, signal: controller.signal });
  controller.abort();
  await parsing;
  assert.equal(syntaxTreeAvailable(view.state, 100_000), false);

  const plain = { state: EditorState.create({ doc: script }), viewport: { from: 0, to: 2000 }, dispatch: () => assert.fail("dispatched") };
  await parseShown(plain);
});
