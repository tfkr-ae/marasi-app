import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { SearchQuery, getSearchQuery, setSearchQuery } from "@codemirror/search";
import { findMemory, forgetFinds, recallFind, rememberFind } from "./editorFindMemory.js";

beforeEach(forgetFinds);

const doc = "GET / HTTP/1.1\nCookie: a=1\nHost: example.com\n";
const stateFor = (key, selection) =>
  EditorState.create({ doc, selection, extensions: findMemory(key) });
// What CodeMirror's openSearchPanel dispatches as the panel opens: the
// selection, or the state's own (empty) query.
const open = (state, search = "") =>
  state.update({ effects: setSearchQuery.of(new SearchQuery({ search })) }).state;

test("a new editor's find opens on the query remembered for its key", () => {
  rememberFind("ledger:request", { search: "Cookie", caseSensitive: true, regexp: false, wholeWord: false, literal: false, replace: "" });
  const query = getSearchQuery(open(stateFor("ledger:request")));
  assert.equal(query.search, "Cookie");
  assert.equal(query.caseSensitive, true);
});

test("each key keeps its own query", () => {
  rememberFind("ledger:request", { search: "Cookie" });
  rememberFind("ledger:response", { search: "Set-Cookie" });
  assert.equal(getSearchQuery(open(stateFor("ledger:response"))).search, "Set-Cookie");
  assert.equal(getSearchQuery(open(stateFor("armory:request"))).search, "");
});

test("a selection is searched with the remembered options", () => {
  rememberFind("ledger:request", { search: "Cookie", caseSensitive: true, replace: "x" });
  const state = stateFor("ledger:request", EditorSelection.single(15, 21));
  const query = getSearchQuery(open(state, "Cookie"));
  assert.equal(query.search, "Cookie");
  assert.equal(query.caseSensitive, true);
  assert.equal(query.replace, "x");
});

test("an editor without a key remembers nothing", () => {
  assert.deepEqual(findMemory(undefined), []);
  assert.equal(recallFind(undefined), undefined);
});
