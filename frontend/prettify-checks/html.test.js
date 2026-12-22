import test from "node:test";
import assert from "node:assert/strict";
import { htmlDifference } from "./html.js";

test("whitespace may come and go at the edges of block-level elements", () => {
  assert.equal(htmlDifference("<div><p>a</p><!--b--><p>c</p>d</div>", "<div>\n  <p> a </p>\n  <!--b-->\n  <p>c</p>\n  d\n</div>\n"), null);
  assert.equal(htmlDifference("<div>a<script src=b></script><a><p>c</p></a></div>", "<div>\n a\n <script src=b></script>\n <a>\n <p>c</p>\n </a></div>"), null);
  assert.equal(htmlDifference("a<select><option>b</select>c", "a<select>\n<option>b\n</select>c"), null);
});

test("whitespace in running text is a difference, added, removed or changed", () => {
  for (const [text, pretty] of [
    ["<p><b>a</b><i>b</i></p>", "<p><b>a</b> <i>b</i></p>"],
    ["<p><b>a</b> <i>b</i></p>", "<p><b>a</b><i>b</i></p>"],
    ["<p>a b</p>", "<p>ab</p>"],
    ["<p>a b</p>", "<p>a  b</p>"],
    ["<p>a b</p>", "<p>a\nb</p>"],
    ["<p>a<b>b</b></p>", "<p>a<b> b</b></p>"],
    ["<p>a<br>b</p>", "<p>a<br>\nb</p>"],
    ["<div><img><img></div>", "<div><img>\n<img></div>"],
    ["<div>a<!--b-->c</div>", "<div>a<!--b--> c</div>"],
    ["<div>a<script></script>c</div>", "<div>a <script></script>c</div>"],
    ["<div>a<a>b<p>c</p></a></div>", "<div>a <a>b<p>c</p></a></div>"],
    ["a<select><option>b</select>c", "a <select><option>b</select>c"],
    ["<div><i></i>a</div>", "<div><i></i> a</div>"],
  ]) {
    assert.match(htmlDifference(text, pretty) ?? "none", /^node \d+/, pretty);
  }
});

test("whitespace that is shown or that moves an element is a difference", () => {
  assert.match(htmlDifference("<pre><p>a</p></pre>", "<pre><p>a</p> </pre>"), /now text " "/);
  assert.match(htmlDifference("<textarea>a</textarea>", "<textarea>a </textarea>"), /was text "a"/);
  assert.match(htmlDifference('<div style="white-space: pre"><p>a</p></div>', '<div style="white-space: pre"> <p>a</p></div>'), /now text/);
  assert.match(htmlDifference("<p><b>a</p><p>b</p>", "<p><b>a</p> <p>b</p>"), /^node/);
  assert.match(htmlDifference("<svg><g/><g/></svg>", "<svg><g/> <g/></svg>"), /now text " "/);
});

test("scripts, styles and JSON are compared as their languages read them", () => {
  assert.equal(htmlDifference("<script>a();b()</script><style>a{b:c}</style>", "<script>\na();\nb()\n</script><style>\na{\nb:c}</style>"), null);
  assert.match(htmlDifference("<script>return_a=b\n(c)</script>", "<script>return_a=b(c);</script>"), /^node/);
  assert.match(htmlDifference("<script>a\n++b</script>", "<script>a++\nb</script>"), /in script 0/);
  assert.match(htmlDifference("<style>a .b{}</style>", "<style>a.b{}</style>"), /in css 0/);
  assert.match(htmlDifference('<script type="application/json">["a b"]</script>', '<script type="application/json">["ab"]</script>'), /in json 0/);
  assert.match(htmlDifference('<script type="text/template">a</script>', '<script type="text/template"> a</script>'), /^node/);
});
