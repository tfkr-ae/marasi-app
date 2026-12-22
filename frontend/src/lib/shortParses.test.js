import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { syntaxTree, syntaxTreeAvailable } from "@codemirror/language";
import { httpHighlighting } from "./httpHighlight.js";
import { parseShown } from "./shortParses.js";

const head = "HTTP/1.1 200 OK\nContent-Type: text/javascript\n\n";
const script = "function add(a, b) {\n  return a + b * 2;\n}\n".repeat(6000);

// What parseShown uses of an editor's view.
const viewOf = (doc, to) => ({
  state: EditorState.create({ doc, extensions: httpHighlighting({ mode: "enabled" }) }),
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
