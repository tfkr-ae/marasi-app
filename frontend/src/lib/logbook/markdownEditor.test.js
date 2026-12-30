import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { parsed } from "../httpHighlight/testParse.js";
import {
  artifactCompletionSource,
  buildMarkdownEditorState,
  createMarkdownCompartments,
  markdownCodeLanguages,
  markdownCompartmentValues,
  savedArtifactsOf,
} from "./markdownEditor.js";

const IMG = { ID: "art-img-1", Filename: "login.png", MimeType: "image/png", Size: 2048 };
const HAR = { ID: "art-har-2", Filename: "trace.har", MimeType: "application/json", Size: 4096 };
const PDF = { ID: "art-pdf-3", Filename: "report [v1].pdf", MimeType: "application/pdf", Size: 512 };
const STAGED = { ID: "staged-1", Filename: "pending.png", MimeType: "image/png", Size: 1024, File: { name: "pending.png" } };

function runCompletion(source, doc, { pos = doc.length, explicit = false } = {}) {
  const state = EditorState.create({ doc });
  return source(new CompletionContext(state, pos, explicit));
}

function applyOption(doc, result, option, pos = doc.length) {
  let state = EditorState.create({ doc });
  if (typeof option.apply === "function") {
    option.apply(
      {
        get state() {
          return state;
        },
        dispatch(spec) {
          state = spec?.state ?? state.update(spec).state;
        },
      },
      option,
      result.from,
      result.to ?? pos,
    );
  } else {
    const insert = option.apply ?? option.label;
    state = state.update({ changes: { from: result.from, to: result.to ?? pos, insert } }).state;
  }
  return state.doc.toString();
}

test("savedArtifactsOf excludes staged uploads and entries without an ID", () => {
  assert.deepEqual(
    savedArtifactsOf([IMG, STAGED, { Filename: "no-id.txt" }, null, HAR]).map((a) => a.ID),
    ["art-img-1", "art-har-2"],
  );
  assert.deepEqual(savedArtifactsOf(null), []);
});

test("artifactCompletionSource triggers on artifact: and replaces prefix cleanly", () => {
  const source = artifactCompletionSource(() => [IMG, HAR, STAGED]);

  // Typing normal prose without explicit trigger returns null.
  assert.equal(runCompletion(source, "Hello world"), null);

  // Typing `artifact:` lists all saved artifacts (excluding staged uploads) with filename label and MIME/size detail.
  const doc = "See artifact:";
  const res = runCompletion(source, doc);
  assert.ok(res);
  assert.deepEqual(
    res.options.map((o) => o.label),
    ["login.png", "trace.har"],
  );
  assert.equal(res.options[0].detail, "image/png · 2 KB");
  assert.equal(res.options[1].detail, "application/json · 4 KB");

  // Applying an image inserts ![filename](artifact:<id>), replacing `artifact:` cleanly.
  assert.equal(applyOption(doc, res, res.options[0]), "See ![login.png](artifact:art-img-1)");
  // Applying a non-image inserts [filename](artifact:<id>).
  assert.equal(applyOption(doc, res, res.options[1]), "See [trace.har](artifact:art-har-2)");

  // Filtering after `artifact:` matches filename or ID without duplicating `artifact:`.
  const filteredDoc = "See artifact:tra";
  const filtered = runCompletion(source, filteredDoc);
  assert.deepEqual(
    filtered.options.map((o) => o.label),
    ["trace.har"],
  );
  assert.equal(applyOption(filteredDoc, filtered, filtered.options[0]), "See [trace.har](artifact:art-har-2)");
});

test("artifactCompletionSource triggers on ![ without duplicating ![ or leaving a stray auto-closed ]", () => {
  const source = artifactCompletionSource(() => [HAR, IMG, PDF]);

  const doc = "Proof: ![";
  const res = runCompletion(source, doc);
  assert.ok(res);
  // Images are boosted ahead of non-images when triggered with `![`.
  assert.ok(res.options.find((o) => o.label === "login.png").boost > res.options.find((o) => o.label === "trace.har").boost);
  const imgOpt = res.options.find((o) => o.label === "login.png");
  const pdfOpt = res.options.find((o) => o.label === "report [v1].pdf");
  assert.equal(applyOption(doc, res, imgOpt), "Proof: ![login.png](artifact:art-img-1)");
  assert.equal(applyOption(doc, res, pdfOpt), "Proof: [report \\[v1\\].pdf](artifact:art-pdf-3)");

  // When CodeMirror's closeBrackets inserted a trailing `]` (`![|]`), swallow it cleanly.
  const autoClosed = "Proof: ![]";
  const resClosed = runCompletion(source, autoClosed, { pos: "Proof: ![".length });
  assert.ok(resClosed);
  assert.equal(
    applyOption(autoClosed, resClosed, resClosed.options.find((o) => o.label === "login.png"), "Proof: ![".length),
    "Proof: ![login.png](artifact:art-img-1)",
  );

  // Typing a query after `![` filters matching artifacts.
  const queryDoc = "![log";
  const resQuery = runCompletion(source, queryDoc);
  assert.deepEqual(
    resQuery.options.map((o) => o.label),
    ["login.png"],
  );
  assert.equal(applyOption(queryDoc, resQuery, resQuery.options[0]), "![login.png](artifact:art-img-1)");
});

test("artifactCompletionSource completes URI inside ](artifact: and works on explicit invocation", () => {
  const source = artifactCompletionSource(() => [IMG, HAR]);

  // Inside an existing Markdown link/image destination, complete only `artifact:<id>)` (or without extra `)` if present).
  const destOpen = "![Custom caption](artifact:";
  const resOpen = runCompletion(source, destOpen);
  assert.ok(resOpen);
  assert.equal(applyOption(destOpen, resOpen, resOpen.options[0]), "![Custom caption](artifact:art-img-1)");

  const destClosed = "[Capture](artifact:tra)";
  const posClosed = "[Capture](artifact:tra".length;
  const resClosed = runCompletion(source, destClosed, { pos: posClosed });
  assert.ok(resClosed);
  assert.deepEqual(
    resClosed.options.map((o) => o.label),
    ["trace.har"],
  );
  assert.equal(applyOption(destClosed, resClosed, resClosed.options[0], posClosed), "[Capture](artifact:art-har-2)");

  // Explicit completion works even without typing `artifact:` or `![`.
  const explicitDoc = "Attach ";
  const resExplicit = runCompletion(source, explicitDoc, { explicit: true });
  assert.ok(resExplicit);
  assert.deepEqual(
    resExplicit.options.map((o) => o.label),
    ["login.png", "trace.har"],
  );
  assert.equal(applyOption(explicitDoc, resExplicit, resExplicit.options[0]), "Attach ![login.png](artifact:art-img-1)");

  // Empty artifact list returns null even on explicit invoke.
  const emptySource = artifactCompletionSource(() => []);
  assert.equal(runCompletion(emptySource, "artifact:"), null);
  assert.equal(runCompletion(emptySource, "![", { explicit: true }), null);
});

test("markdownCodeLanguages resolves installed code-block languages and returns null for unknown info", () => {
  for (const name of ["js", "JavaScript", "ts", "jsx", "tsx", "json", "html", "css", "xml", "svg", "lua", "http", "json title=req"]) {
    assert.ok(markdownCodeLanguages(name), `expected language for ${name}`);
  }
  assert.equal(markdownCodeLanguages(""), null);
  assert.equal(markdownCodeLanguages("unknownlang"), null);
});

test("buildMarkdownEditorState builds, parses GFM + fenced code blocks, and reconfigures compartments cleanly", () => {
  const doc = [
    "# SQL Injection",
    "",
    "| Param | Payload |",
    "| --- | --- |",
    "| `id` | `' OR 1=1--` |",
    "",
    "```json",
    '{"ok": true}',
    "```",
    "",
    "```http",
    "GET /admin HTTP/1.1",
    "Host: example.com",
    "```",
  ].join("\n");

  const compartments = createMarkdownCompartments();
  const values = markdownCompartmentValues({
    light: true,
    wrap: true,
    readonly: false,
    placeholder: "Write markdown",
    ariaLabel: "Writeup",
    fieldId: "logbook-WriteUp",
  });
  const state = parsed(
    buildMarkdownEditorState({
      doc,
      compartments,
      values,
      getArtifacts: () => [IMG],
      autoGrow: true,
    }),
  );

  assert.equal(state.doc.toString(), doc);
  assert.equal(state.readOnly, false);

  // Verify both Markdown GFM nodes and nested fenced code-block nodes are parsed.
  const tree = syntaxTree(state);
  const nodeNames = new Set();
  tree.iterate({ enter: (node) => nodeNames.add(node.name) });
  assert.ok(nodeNames.has("ATXHeading1"));
  assert.ok(nodeNames.has("Table"));
  assert.ok(nodeNames.has("FencedCode"));
  assert.equal(tree.resolveInner(doc.indexOf('"ok"') + 1, 1).name, "PropertyName", "nested JSON code block should be parsed");
  assert.equal(tree.resolveInner(doc.indexOf("GET") + 1, 1).name, "Method", "nested HTTP code block should be parsed");

  // Reconfiguring every compartment (dark mode, nowrap, readonly) yields a valid state.
  const nextValues = markdownCompartmentValues({
    light: false,
    wrap: false,
    readonly: true,
    placeholder: "",
    ariaLabel: "Writeup",
  });
  const nextState = state.update({
    effects: [
      compartments.theme.reconfigure(nextValues.theme),
      compartments.wrap.reconfigure(nextValues.wrap),
      compartments.vim.reconfigure(nextValues.vim),
      compartments.ro.reconfigure(nextValues.ro),
      compartments.placeholder.reconfigure(nextValues.placeholder),
      compartments.attrs.reconfigure(nextValues.attrs),
    ],
  }).state;
  assert.equal(nextState.readOnly, true);
});
