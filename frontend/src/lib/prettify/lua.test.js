import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, redo, undo } from "@codemirror/commands";
import { get } from "svelte/store";
import { createEditableText } from "./editableText.js";
import { canPrettify, FORMATTERS, prettify, prettifyToSend } from "./formatters.js";
import { wouldChange } from "./jobs.js";
import { laysOutAs } from "./testHelpers.js";
import { cpuMs } from "../testTime.js";

const laysOut = laysOutAs("lua");

test("lua is registered in FORMATTERS and prettifiable", () => {
  assert.equal(canPrettify("lua"), true);
  assert.equal(typeof FORMATTERS.lua, "function");
});

test("indents functions, conditionals, loops, repeat-until, and standalone do blocks", () => {
  laysOut(
    [
      "local function check(req)",
      "    if req:method() == 'POST' then",
      "  for i = 1, 3 do",
      "        while i > 0 do",
      "repeat",
      "            i = i - 1",
      "until i == 0",
      "      end",
      "end",
      "    elseif req:method() == 'PUT' then",
      "        do",
      "      marasi:log('put')",
      "        end",
      "  else",
      "      return false",
      "    end",
      "  return true",
      "end",
    ].join("\n"),
    "local function check(req)",
    "  if req:method() == 'POST' then",
    "    for i = 1, 3 do",
    "      while i > 0 do",
    "        repeat",
    "          i = i - 1",
    "        until i == 0",
    "      end",
    "    end",
    "  elseif req:method() == 'PUT' then",
    "    do",
    "      marasi:log('put')",
    "    end",
    "  else",
    "    return false",
    "  end",
    "  return true",
    "end",
  );
});

test("indents nested tables, hook exports, and call arguments without double-indenting same-line openers", () => {
  laysOut(
    [
      "return {",
      "request = function(req)",
      "local cfg = {",
      "  headers = {",
      "    'X-Test',",
      "  },",
      "}",
      "marasi:emit('notify', {",
      "message = 'done',",
      "})",
      "end,",
      "}",
    ].join("\n"),
    "return {",
    "  request = function(req)",
    "    local cfg = {",
    "      headers = {",
    "        'X-Test',",
    "      },",
    "    }",
    "    marasi:emit('notify', {",
    "      message = 'done',",
    "    })",
    "  end,",
    "}",
  );
});

test("keeps single-line blocks and inline tables on one line", () => {
  laysOut(
    [
      "local function f(x)",
      "  if not x then return nil end",
      "  local t = { a = 1, b = 2 }",
      "  local fn = function(v) return v + 1 end",
      "  for i = 1, 3 do t[i] = fn(i) end",
      "  repeat x = x - 1 until x <= 0",
      "  return t",
      "end",
    ].join("\n"),
    "local function f(x)",
    "  if not x then return nil end",
    "  local t = { a = 1, b = 2 }",
    "  local fn = function(v) return v + 1 end",
    "  for i = 1, 3 do t[i] = fn(i) end",
    "  repeat x = x - 1 until x <= 0",
    "  return t",
    "end",
  );
});

test("preserves single-quoted, double-quoted, and long bracket strings verbatim", () => {
  const source = [
    "local function strings()",
    "local a = 'if end { }  \"quoted\" \\'escaped\\''",
    'local b = "function do  \'single\' \\"escaped\\""',
    "local c = [[",
    "    indented verbatim line",
    "  if true then",
    "      end",
    "]]",
    "local d = [=[",
    "  contains ]] inside",
    "    keeps   spaces",
    "]=]",
    "return a, b, c, d",
    "end",
  ].join("\n");

  laysOut(
    source,
    "local function strings()",
    "  local a = 'if end { }  \"quoted\" \\'escaped\\''",
    '  local b = "function do  \'single\' \\"escaped\\""',
    "  local c = [[",
    "    indented verbatim line",
    "  if true then",
    "      end",
    "]]",
    "  local d = [=[",
    "  contains ]] inside",
    "    keeps   spaces",
    "]=]",
    "  return a, b, c, d",
    "end",
  );
});

test("preserves line comments and block comments verbatim without letting keywords inside them affect indentation", () => {
  const source = [
    "-- top comment with function if then {",
    "local function f()",
    "  -- indented comment with end }",
    "local x = 1 -- trailing comment with if then",
    "--[[",
    "    block comment line with end",
    "  and   spaces",
    "]]",
    "--[==[",
    "  nested ]] block comment with function",
    "]==]",
    "return x",
    "end",
  ].join("\n");

  laysOut(
    source,
    "-- top comment with function if then {",
    "local function f()",
    "  -- indented comment with end }",
    "  local x = 1 -- trailing comment with if then",
    "  --[[",
    "    block comment line with end",
    "  and   spaces",
    "]]",
    "  --[==[",
    "  nested ]] block comment with function",
    "]==]",
    "  return x",
    "end",
  );
});

test("handles multi-line conditions, function parameter lists, and indexing brackets cleanly", () => {
  laysOut(
    [
      "local function handler(",
      "req,",
      "opts",
      ")",
      "if req:method() == 'POST'",
      "and req:path() == '/api' then",
      "local val = tbl[",
      "1",
      "]",
      "return val",
      "end",
      "end",
    ].join("\n"),
    "local function handler(",
    "  req,",
    "  opts",
    ")",
    "  if req:method() == 'POST'",
    "    and req:path() == '/api' then",
    "    local val = tbl[",
    "      1",
    "    ]",
    "    return val",
    "  end",
    "end",
  );
});

test("collapses excessive blank lines, strips trailing spaces, and preserves CRLF via prettifyToSend", () => {
  laysOut("  \n\nlocal a = 1   \n\n\n\nlocal b = 2\t\n\n", "local a = 1", "", "local b = 2");

  const crlf = "function f()\r\nreturn 1\r\nend";
  assert.equal(prettifyToSend(crlf, "lua"), "function f()\r\n  return 1\r\nend");
});

test("prettifyToSend formats Lua even when it starts with a comment or mentions HTTP/1.1", () => {
  const source = [
    "--hooks",
    "req:headers():get('Host')",
    "local function check(req)",
    'if req:body() == "HTTP/1.1 200 OK" then',
    "return true",
    "end",
    "end",
  ].join("\n");

  const expected = [
    "--hooks",
    "req:headers():get('Host')",
    "local function check(req)",
    '  if req:body() == "HTTP/1.1 200 OK" then',
    "    return true",
    "  end",
    "end",
  ].join("\n");

  assert.equal(prettify(source, "lua"), expected);
  assert.equal(prettifyToSend(source, "lua"), expected);
});

test("truncated, invalid, and deeply nested Lua is laid out safely in linear time", () => {
  laysOut("end\n}\nfunction f()\nlocal x = 1", "end", "}", "function f()", "  local x = 1");
  laysOut("local s = [[unclosed\n  line 2", "local s = [[unclosed\n  line 2");
  laysOut("--[[unclosed\n  comment", "--[[unclosed\n  comment");
  laysOut("local t = tbl[a[1]]", "local t = tbl[a[1]]");

  const deep = "do\n".repeat(5000) + "x = 1\n" + "end\n".repeat(5000);
  const ms = cpuMs(() => {
    const out = prettify(deep, "lua");
    assert.equal(out.replace(/\s/g, ""), deep.replace(/\s/g, ""));
  });
  assert.ok(ms < 500, `${Math.round(ms)} ms`);
});

test("handles standalone then/do lines, escaped multiline strings, float literals, dot-accessed keywords, and minus spacing", () => {
  laysOut(
    [
      "if a",
      "and b",
      "then",
      "local s = 'line1 \\",
      "    kept indent'",
      "local n = a - -b",
      "local f = 1.",
      "local c = 1..2",
      "local k = tbl.end",
      "elseif c",
      "or d",
      "then",
      "x()",
      "end",
    ].join("\n"),
    "if a",
    "  and b",
    "then",
    "  local s = 'line1 \\",
    "    kept indent'",
    "  local n = a - -b",
    "  local f = 1.",
    "  local c = 1..2",
    "  local k = tbl.end",
    "elseif c",
    "  or d",
    "then",
    "  x()",
    "end",
  );

  // Unclosed backslash-continued quote ends at the next unescaped newline.
  laysOut("function f()\nlocal s = 'a \\\nb\nend", "function f()", "  local s = 'a \\", "b", "end");
});

test("Lua Prettify integrates with EditableText and CodeMirror undo/redo history", async () => {
  const raw = "function hook(req)\n\tif req:method() == 'POST' then\n\t\tmarasi:log('hit')\n\tend\nend";
  const expected = "function hook(req)\n  if req:method() == 'POST' then\n    marasi:log('hit')\n  end\nend";

  let sent = raw;
  const edit = createEditableText({
    bodyOf: () => ({ from: 0, format: "lua" }),
    isMessage: () => false,
    prettify: async (text, { from, format }) => text.slice(0, from) + prettifyToSend(text.slice(from), format),
    compact: async (text) => text,
    offer: {
      now: (text, { from, format }) => prettifyToSend(text.slice(from), format) !== text.slice(from),
      later: async (text, { from, format }) => prettifyToSend(text.slice(from), format) !== text.slice(from),
    },
    onChange: (next) => (sent = next),
  });

  edit.load({ id: "hooks.lua", text: raw });
  let state = EditorState.create({ doc: raw, extensions: [history(), edit.extension] });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec) {
      const startState = state;
      const tr = spec.state ? spec : startState.update(spec);
      state = tr.state;
      const update = { startState, state: tr.state, docChanged: tr.docChanged, transactions: [tr] };
      for (const listener of tr.state.facet(EditorView.updateListener)) listener(update);
    },
  };
  edit.opened(view);

  assert.equal(get(edit).offered, true);
  assert.equal(get(edit).prettified, false);

  await edit.toggle();
  assert.equal(sent, expected);
  assert.equal(state.doc.toString(), expected);
  assert.equal(get(edit).prettified, true);

  // Undo reverts Prettify in a single history step.
  undo(view);
  assert.equal(sent, raw);
  assert.equal(get(edit).prettified, false);

  // Redo reapplies Prettify cleanly.
  redo(view);
  assert.equal(sent, expected);
  assert.equal(get(edit).prettified, true);

  // Toggling Prettify off restores original text verbatim.
  await edit.toggle();
  assert.equal(sent, raw);
  assert.equal(get(edit).prettified, false);

  // Worker job helper matches what EditableText/paneToggleMenu offer checks use.
  assert.equal(wouldChange("prettifyToSend", raw, "lua"), true);
  assert.equal(wouldChange("prettifyToSend", expected, "lua"), false);

  edit.destroy();
});
