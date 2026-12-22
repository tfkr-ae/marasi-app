import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, serialize } from "parse5";
import { showHtmlReferences, showJsonEscapes, showXmlReferences } from "./escapes.js";
import { prettify, prettifyToRead, prettifyToSend } from "./formatters.js";
import { JOBS } from "./jobs.js";

test("escaped letters, digits and symbols read as themselves", () => {
  assert.equal(showJsonEscapes(String.raw`{"a":"\u0627\u062a\u062D\u0627\u062f"}`), '{"a":"اتحاد"}');
  assert.equal(showJsonEscapes(String.raw`"\u00e9 \u4e2d\u6587 \u0661 \u20ac \u064e"`), '"é 中文 ١ € َ"');
  assert.equal(showJsonEscapes(String.raw`"\ud83d\ude00"`), '"😀"');
});

test("escaped slashes and plain characters read as themselves", () => {
  assert.equal(showJsonEscapes(String.raw`{"u":"https:\/\/shop.example\/a","s":"it\u0027s \u0041\u002b1\u002f2"}`), '{"u":"https://shop.example/a","s":"it\'s A+1/2"}');
});

test("XML's numeric references read as their characters, where they are references", () => {
  assert.equal(showXmlReferences('<a t="&#1575;"><b>&#1575;&#x62A; &#x1F600; &#233;</b></a>'), '<a t="ا"><b>ات 😀 é</b></a>');
  for (const kept of ["<b>&#60;i&#x3e; &#38;amp; &#34; &#39; &#160; &#8203; &#x202e; &#xD800; &#0; &#9999999; &amp; &eacute;</b>", "<!-- &#1575; --><![CDATA[&#1575;]]><?p &#1575;?>", '<!DOCTYPE a [<!ENTITY x "&#1575;">]>', "<!-- &#1575;"])
    assert.equal(showXmlReferences(kept), kept);
  assert.equal(prettifyToRead("<a><b>&#1575;</b></a>", "xml"), "<a>\n  <b>ا</b>\n</a>");
  assert.equal(prettifyToSend("<a><b>&#1575;</b></a>", "xml"), "<a>\n  <b>&#1575;</b>\n</a>");
});

test("HTML's references read as their characters, where they are references", () => {
  assert.equal(
    showHtmlReferences('<title>&#1575;</title><p title="&#1575; &quot;x&quot;">&#1575;&#x62A; &eacute; &copy; &mdash; &Omega;</p><textarea>&#233;</textarea>'),
    '<title>ا</title><p title="ا &quot;x&quot;">ات é © — Ω</p><textarea>é</textarea>',
  );
  for (const kept of [
    '<p>&lt;b&gt; &amp;eacute; &#60; &#38;#1575; &quot; &#39; &apos; &nbsp; &#160; &zwnj; &rlm; &shy; &#8238; &eacute &nosuch; &toString; &#146;</p>',
    '<script>var a="&#1575;&eacute;"</script><style>a::after{content:"&eacute;"}</style><!-- &eacute; --><noscript>&eacute;</noscript>',
    '<script><!--<script>&eacute;</script>&eacute;--></script>',
    "<SCRIPT>&eacute;",
    "<!-- &eacute;",
  ])
    assert.equal(showHtmlReferences(kept), kept);
  // On again after what is skipped.
  assert.equal(showHtmlReferences("<!-- &eacute; --><script>&eacute;</script>&eacute;"), "<!-- &eacute; --><script>&eacute;</script>é");
  assert.equal(prettifyToRead("<div><p>&#1575;</p></div>", "html"), "<div>\n  <p>ا</p>\n</div>");
  assert.equal(prettifyToSend("<div><p>&#1575;</p></div>", "html"), "<div>\n  <p>&#1575;</p>\n</div>");
});

test("a browser reads the same page from it", () => {
  const parts = ["&#1575;", "&#x62A;", "&eacute;", "&amp;", "&lt;", "&#60;", "&nbsp;", "&copy;", "&#39;", "a ", '"', "<p>", "</p>", '<a title="', '">', "<script>", "</script>", "<style>", "</style>", "<!--", "-->", "<title>", "</title>", "<textarea>", "</textarea>", "<svg>", "<![CDATA[", "]]>", "</svg>"];
  let seed = 11;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 6000; round++) {
    const page = Array.from({ length: 1 + next(14) }, () => parts[next(parts.length)]).join("");
    assert.equal(serialize(parse(showHtmlReferences(page))), serialize(parse(page)), page);
  }
});

test("an escape that hides something stays", () => {
  for (const kept of [
    String.raw`"\u003cscript\u003e \u0026 \u0022 \u005c \u0000 \u001b \u0020 \u007f"`,
    String.raw`"\u0085 \u00a0 \u2003 \u2028 \u3000"`,
    String.raw`"\u200b \u200d \u200f \u202e \u2066 \u00ad \ufeff \ufe0f"`,
    String.raw`"\ud83d \ude00 \ude00\ud83d \ufffd \uffff"`,
    String.raw`"<\/script> <\u002fb> \n \" \u06 \uzzzz"`,
  ])
    assert.equal(showJsonEscapes(kept), kept);
});

test("a backslash that is itself escaped starts no escape", () => {
  assert.equal(showJsonEscapes(String.raw`"\\u0627 \\\u0627 \\\\u0627"`), String.raw`"\\u0627 \\ا \\\\u0627"`);
});

test("the value is the same: only its spelling changes", () => {
  const units = [0x22, 0x27, 0x2f, 0x41, 0x3c, 0x5c, 0xa0, 0xe9, 0x627, 0x64e, 0x200b, 0x202e, 0x4e2d, 0xd83d, 0xde00, 0xfeff, 0xfffd];
  let seed = 7;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 3000; round++) {
    let body = '{"k":"';
    for (let i = next(12); i >= 0; i--)
      body += [() => `\\u${units[next(units.length)].toString(16).padStart(4, "0")}`, () => "\\\\", () => "\\/", () => "<", () => "u0627", () => "ab "][next(6)]();
    body += '"}';
    assert.deepEqual(JSON.parse(showJsonEscapes(body)), JSON.parse(body), body);
  }
});

test("only a text to read has them written out", () => {
  const body = String.raw`{"name":"\u0627\u062a","n":9007199254740993}`;
  assert.equal(prettifyToRead(body, "json"), '{\n  "name": "ات",\n  "n": 9007199254740993\n}');
  assert.equal(prettifyToRead(`${body}\n${body}`, "ndjson").match(/ات/g).length, 2);
  assert.equal(JOBS.prettify(body, "json"), prettifyToRead(body, "json"), "read-only panes ask for this one");
  for (const same of [prettify, prettifyToSend]) assert.equal(same(body, "json"), String.raw`{` + '\n  "name": "\\u0627\\u062a",\n  "n": 9007199254740993\n}');
  // Laid out already, it still has something to show.
  assert.equal(prettifyToRead(String.raw`"\u0627"`, "json"), '"ا"');
  // What is sent keeps its slashes too.
  assert.equal(prettifyToSend(String.raw`{"u":"\/a"}`, "json"), String.raw`{` + '\n  "u": "\\/a"\n}');
  // Other formats write their escapes otherwise.
  assert.equal(prettifyToRead(String.raw`var a="\u0627"`, "js"), String.raw`var a = "\u0627"`);
});
