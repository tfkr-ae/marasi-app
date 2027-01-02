import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EditorState } from "@codemirror/state";
import { StreamLanguage } from "@codemirror/language";
import { CompletionContext } from "@codemirror/autocomplete";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { checkpointCompletionSource, extensionCompletionSource } from "./autocomplete.js";
import { CHECKPOINT_API, CHECKPOINT_TYPES, MARASI_API, TYPE_DEFINITIONS } from "./definitions.js";
import { CHECKPOINT_SNIPPETS, EXTENSION_SNIPPETS } from "./snippets.js";

// marasiLuaReference.json is the Lua API of the pinned Marasi, recorded by
// scripts/record-lua-reference.sh. The editor's autocomplete is written by
// hand, so these tests keep it naming what Marasi registers.
const reference = JSON.parse(readFileSync(new URL("./marasiLuaReference.json", import.meta.url), "utf8"));

// Marasi's type names and the ones the autocomplete uses.
const TYPE_NAMES = {
  req: "http.Request",
  res: "http.Response",
  cookie: "http.Cookie",
  header: "http.Header",
  url: "url.URL",
  regexp: "regexp.Regexp",
  scope: "scope.Scope",
  wsmsg: "websocket.Message",
  streammsg: "stream.Message",
  RequestBuilder: "RequestBuilder",
  documents: "documents",
  launchpad: "launchpad",
  logbook: "logbook",
  secrets: "secrets",
  settings: "settings",
  state: "state",
  streams: "streams",
  traffic: "traffic",
  waypoints: "waypoints",
  websocket: "websocket",
};

// What each editor completes, and the part of the recording it must match.
const EDITORS = [
  { name: "extensions", api: MARASI_API, types: TYPE_DEFINITIONS, snippets: EXTENSION_SNIPPETS, recorded: reference },
  { name: "Checkpoint", api: CHECKPOINT_API, types: CHECKPOINT_TYPES, snippets: CHECKPOINT_SNIPPETS, recorded: reference.checkpoint },
];

// Every library under marasi, as "marasi.crypto.aes" → its function names.
function libraries(node, path, out = {}) {
  const functions = [];
  for (const [name, child] of Object.entries(node.children ?? {})) {
    if (child.type === "namespace") libraries(child, `${path}.${name}`, out);
    else functions.push(name);
  }
  if (functions.length) out[path] = functions.sort();
  return out;
}

for (const { name, api, types, snippets, recorded } of EDITORS) {
  test(`${name}: the autocomplete lists every library function Marasi registers, and no other`, () => {
    const want = Object.fromEntries(Object.entries(recorded.libraries).map(([lib, fns]) => [lib, [...fns].sort()]));
    assert.deepEqual(libraries(api.marasi, "marasi"), want);
  });

  test(`${name}: the autocomplete lists every method of every type Marasi passes to Lua, and no other`, () => {
    const ours = Object.fromEntries(Object.entries(types).map(([type, { methods }]) => [type, Object.keys(methods).sort()]));
    const want = Object.fromEntries(Object.entries(recorded.types).map(([type, methods]) => [TYPE_NAMES[type] ?? type, [...methods].sort()]));
    assert.deepEqual(ours, want);
  });

  test(`${name}: there is a snippet for every hook, and no other`, () => {
    assert.deepEqual(snippets.map((snippet) => snippet.label).sort(), [...recorded.hooks].sort());
  });
}

test("emit's detail names every Extension event Marasi reserves", () => {
  assert.ok(reference.events.length);
  for (const event of reference.events) assert.match(MARASI_API.marasi.children.emit.details, new RegExp(`\\b${event}\\b`));
});

// The labels `source` offers at the end of `text`.
function offered(source, text) {
  const state = EditorState.create({ doc: text, extensions: [StreamLanguage.define(lua)] });
  return (source(new CompletionContext(state, text.length, true))?.options ?? []).map((option) => option.label);
}

test("each editor completes its own API", () => {
  assert.deepEqual(offered(extensionCompletionSource, "marasi:doc"), ["documents"]);
  assert.deepEqual(offered(extensionCompletionSource, "marasi:documents():ren"), ["rename"]);
  assert.deepEqual(offered(extensionCompletionSource, "marasi:settings():g"), ["get"]);
  assert.deepEqual(offered(extensionCompletionSource, "settings:g"), ["get"]);
  assert.deepEqual(offered(extensionCompletionSource, "marasi:way"), ["waypoints"]);
  assert.deepEqual(offered(extensionCompletionSource, "marasi:waypoints():res"), ["resolve"]);
  assert.deepEqual(offered(extensionCompletionSource, "waypoints:set_"), ["set_text"]);
  assert.deepEqual(offered(extensionCompletionSource, "marasi:web"), ["websocket"]);
  assert.deepEqual(offered(extensionCompletionSource, "marasi:websocket():get_"), ["get_by_request"]);
  assert.deepEqual(offered(extensionCompletionSource, "websocket:mes").sort(), ["message", "messages"]);
  assert.deepEqual(offered(extensionCompletionSource, "marasi:str"), ["streams"]);
  assert.deepEqual(offered(extensionCompletionSource, "marasi:streams():mes").sort(), ["message", "messages"]);
  assert.deepEqual(offered(extensionCompletionSource, "streams:mes").sort(), ["message", "messages"]);
  assert.deepEqual(offered(extensionCompletionSource, "request:set_h"), ["set_host", "set_highlight"]);
  assert.deepEqual(offered(checkpointCompletionSource, "marasi:doc"), []);
  assert.deepEqual(offered(checkpointCompletionSource, "marasi:way"), []);
  assert.deepEqual(offered(checkpointCompletionSource, "marasi:web"), []);
  assert.deepEqual(offered(checkpointCompletionSource, "marasi:str"), []);
  assert.deepEqual(offered(checkpointCompletionSource, "request:set_h"), []);
  assert.deepEqual(offered(checkpointCompletionSource, "request:pat"), ["path"]);
  assert.deepEqual(offered(checkpointCompletionSource, "marasi.strings:has_p"), ["has_prefix"]);
  assert.deepEqual(offered(checkpointCompletionSource, "interceptS"), ["interceptStreamMessage"]);
});
