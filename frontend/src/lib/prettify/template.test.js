import { test } from "node:test";
import assert from "node:assert/strict";
import { templatePieces } from "../httpHighlight/armoryMarkers.js";
import { compactTemplate, prettifyTemplate } from "./template.js";

const lines = (...all) => all.join("\n");
const json = (text) => prettifyTemplate(text, "json");
const oneLine = (text) => compactTemplate(text, "json");

test("a marker or action that is a whole value, a key or part of either stays one piece", () => {
  assert.equal(
    json('{"id":@@1@@,"s":"id-@@a b@@.upper().base64()",@@"k"@@:@@1@@23,"u":"{{uuid}}","n":{{.Payload 5 "4 2"}},"t":tr@@ue@@}'),
    lines(
      "{",
      '  "id": @@1@@,',
      '  "s": "id-@@a b@@.upper().base64()",',
      '  @@"k"@@: @@1@@23,',
      '  "u": "{{uuid}}",',
      '  "n": {{.Payload 5 "4 2"}},',
      '  "t": tr@@ue@@',
      "}",
    ),
  );
});

test("JSON, line breaks and an escaped @ in a marker stay as they are written", () => {
  assert.equal(
    json('{"a":@@{"b":[1,2],\n"c":"x"}@@,"d":[@@a\\@@b, c@@,@@@@,@@ @@]}'),
    lines("{", '  "a": @@{"b":[1,2],\n"c":"x"}@@,', '  "d": [', "    @@a\\@@b, c@@,", "    @@@@,", "    @@ @@", "  ]", "}"),
  );
});

test("a bracket whose other half is in a marker counts for the layout, up to where a payload without it ends the body", () => {
  assert.equal(json('{"a":@@{"b":1@@,"c":2},"d":3}'), lines("{", '  "a": @@{"b":1@@,', '    "c": 2', '  },"d":3}'));
});

test("escapes are read as Marasi reads them", () => {
  // The body {"a":"\"{ @@","b":"\\"} as a captured pair becomes a template.
  assert.equal(json('{"a":"\\\\"{ \\@\\@","b":"\\\\\\\\"}'), lines("{", '  "a": "\\\\"{ \\@\\@",', '  "b": "\\\\\\\\"', "}"));
  assert.equal(json('{"a":"{{`{{`}} x","b":1}'), lines("{", '  "a": "{{`{{`}} x",', '  "b": 1', "}"));
});

test("text beside a marker is never parted from it or joined to it", () => {
  assert.equal(json("[1@@2@@,@@a@@@@b@@,-@@4@@.5]"), lines("[", "  1@@2@@,", "  @@a@@@@b@@,", "  -@@4@@.5", "]"));
  assert.equal(oneLine("[ 1@@2@@ , @@a@@@@b@@ ]"), "[1@@2@@,@@a@@@@b@@]");
  assert.equal(prettifyTemplate("a=@@1@@;b=c-@@-2@@;", "js"), "a =@@1@@;\nb = c-@@-2@@;");
});

test("after a quote in a marker, only what is outside a string with it and without it changes", () => {
  assert.equal(json('[1,@@"a@@,  2,"d"]'), lines("[", "  1,", '  @@"a@@,  2,"d"]'));
});

test("a template that never closes a marker or action is laid out up to it", () => {
  assert.equal(json('{"a":1,"b":@@x, "c":[1,2]}'), lines("{", '  "a": 1,', '  "b": @@x, "c":[1,2]}'));
  assert.equal(json('{"a":1,"b":{{x, "c":[1,2]}'), lines("{", '  "a": 1,', '  "b": {{x, "c":[1,2]}'));
});

test("whitespace that keeps a brace from opening an action stays when JSON is compacted", () => {
  assert.equal(oneLine("{\n  @@k@@: 1,\n  \"a\": { @@k@@: { {{uuid}}: 2 } }\n}"), '{ @@k@@:1,"a":{ @@k@@:{ {{uuid}}:2}}}');
  assert.equal(oneLine("{\n  {\n    1\n  }\n}"), "{ {1}}");
});

test("compacting keeps what a marker holds, line breaks included", () => {
  assert.equal(oneLine('{\n  "a": @@{\n  "b": 1 }@@.hex(),\n  "c": "@@ x  y @@"\n}'), '{"a":@@{\n  "b": 1 }@@.hex(),"c":"@@ x  y @@"}');
});

test("a template with branches is left alone: one can hold half a string", () => {
  for (const text of ['{"a":{{if .X}}"b{{else}}"c{{end}}  d", "e":1}', '[1{{if .X}},2{{end}}]', "[{{- range $i := .X -}}1,{{end}}2]"]) assert.equal(json(text), text);
});

test("an action is read as what it prints", () => {
  assert.equal(json('{"a":{{"\\"b  c"}}  d","e":1}'), lines("{", '  "a": {{"\\"b  c"}}  d",', '  "e": 1', "}"));
  // The comment prints nothing, so the quote after it is escaped.
  const text = '{"a":"x\\\\{{/* c */}}",  "b":1}';
  assert.equal(json(text), text);
});

test("strings in single quotes stay whole, around a marker and in one", () => {
  assert.equal(json("{'a  b':'@@x,  y@@  z, 1','c':@@'d,  e'@@}"), lines("{", "  'a  b': '@@x,  y@@  z, 1',", "  'c': @@'d,  e'@@", "}"));
});

test("JSON whose whitespace could mean something stays as it is, in a marker too", () => {
  for (const text of ["[3 @@4@@ 5,1]", "[ @@a@@\n@@b@@ ]", '{"id":@@1@@ UNION  SELECT 1,2}', '{"a":f(@@1@@, 2)}', "@@null@@\n{\"a\": 1}", "{'a': '@@b@@,  1}", '{"id": 1 OR 1=1}', '{"a":1}\n{"b":@@2@@}', '[1,@@2 // two\n@@,3]', "{\"a\":1}\n@@2@@"]) {
    assert.equal(json(text), text);
    assert.equal(oneLine(text), text);
  }
});

test("the other formats keep markers whole", () => {
  assert.equal(prettifyTemplate("<a><b>@@<x/>@@</b><c d='@@e@@'/></a>", "xml"), lines("<a>", "  <b>@@<x/>@@</b>", "  <c d='@@e@@'/>", "</a>"));
  assert.equal(prettifyTemplate("a{color:@@red@@;top:{{uuid}}}", "css"), lines("a {", "  color: @@red@@;", "  top: {{uuid}}", "}"));
  assert.equal(prettifyTemplate("<div><p>@@a  b@@</p><p>c</p></div>", "html"), lines("<div>", "  <p>@@a  b@@</p>", "  <p>c</p>", "</div>"));
  assert.equal(prettifyTemplate("a=@@1@@", "form"), "a=@@1@@");
});

// Templates from pieces that meet in every way.
const PARTS = [
  "{", "}", "[", "]", ",", ":", '"', '"', " ", "  ", "\n", "\r\n", "\t", "a", "1", "true", "-", "'", "`", "/", "<", ">", ";", "(", ")", "=",
  '"k":', '"v  w"', "\\\\", '\\\\"', "\\@", "\\", "@", "@@1@@", "@@a b@@.upper()", '@@"@@', "@@{@@", "@@ @@", "@@@@", '@@{"x": [1,\n2]}@@.hex().raw()',
  "@@a\\@@b\\\\@@", "@@", "{{", "}}", "{{uuid}}", "{{`{{`}}", '{{- .Payload 0 "x}}" -}}', "{{`a@@b@@`}}", "{{if 1}}", "{{end}}",
];
const solid = (text) => text.replace(/[\t-\r ]+/g, "");

/** The markers and actions of `text` in order, and the text around them without its whitespace. */
function split(text) {
  const pieces = [];
  const around = [];
  let at = 0;
  for (const { from, to } of templatePieces(text)) {
    pieces.push(text.slice(from, to));
    around.push(solid(text.slice(at, from)));
    at = to;
  }
  return { pieces, around: [...around, solid(text.slice(at))] };
}

test("for any template, the pieces stay in order and only whitespace around them changes", () => {
  let seed = 1;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let changed = 0;
  for (let n = 0; n < 20000; n++) {
    const text = Array.from({ length: 1 + random(24) }, () => PARTS[random(PARTS.length)]).join("");
    for (const format of ["json", "js", "css", "xml", "html"]) {
      for (const change of [prettifyTemplate, compactTemplate]) {
        const out = change(text, format);
        if (out === text) continue;
        changed++;
        assert.deepEqual(split(out), split(text), JSON.stringify({ text, out, format }));
      }
    }
  }
  assert.ok(changed > 20000, String(changed));
});

test("a body whose breaks are all CRLF is laid out with CRLF, and one in a marker stays", () => {
  assert.equal(json('{"a":@@x\r\ny@@,\r\n"b":1}'), '{\r\n  "a": @@x\r\ny@@,\r\n  "b": 1\r\n}');
  assert.equal(json('{"a":@@x\ny@@,\r\n"b":1}'), '{\n  "a": @@x\ny@@,\n  "b": 1\n}');
});
