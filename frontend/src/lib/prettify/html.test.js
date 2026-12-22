import test from "node:test";
import assert from "node:assert/strict";
import { FORMATTERS } from "./formatters.js";

/** Checks how `source` is laid out, and that prettifying it again changes nothing. */
function laysOut(source, ...expected) {
  const pretty = FORMATTERS.html(source);
  assert.equal(pretty, expected.join("\n"));
  assert.equal(FORMATTERS.html(pretty), pretty);
}
/** The lines of another formatter's result, whose own tests say what it looks like. */
const indented = (pretty, by) => pretty.split("\n").map((line) => " ".repeat(by) + line);
const stays = (source) => laysOut(source, source);

test("a page on one line gets a line per block-level element, with its text beside it", () => {
  laysOut(
    '<!doctype html><html lang=en><head><meta charset=utf-8><title>A  b</title><link rel=x></head><body class="a>b"><!-- c --><div><h1>One</h1><p>Two <b>three</b><i>four</i>.</p><hr></div></body></html>',
    "<!doctype html>",
    "<html lang=en>",
    "  <head>",
    "    <meta charset=utf-8>",
    "    <title>A  b</title>",
    "    <link rel=x>",
    "  </head>",
    '  <body class="a>b">',
    "    <!-- c -->",
    "    <div>",
    "      <h1>One</h1>",
    "      <p>Two <b>three</b><i>four</i>.</p>",
    "      <hr>",
    "    </div>",
    "  </body>",
    "</html>",
  );
});

test("no whitespace is added to or taken from running text", () => {
  stays("<p>a<b>b</b><i>c</i> <a>d</a>  <img><img>\n e<br>f<!-- g -->h<script></script>i</p>");
  laysOut("<div>a <b>b</b><p>c</p><i>d</i><i>e</i></div>", "<div>", "  a <b>b</b>", "  <p>c</p>", "  <i>d</i><i>e</i>", "</div>");
});

test("an inline element around a block-level one is laid out with it, but keeps to the text beside it", () => {
  laysOut("<div><a><div>b</div></a></div>", "<div>", "  <a>", "    <div>b</div>", "  </a>", "</div>");
  laysOut("<div>x<a>y<p>b</p>z</a>w</div>", "<div>", "  x<a>y", "    <p>b</p>", "    z</a>w", "</div>");
  laysOut("<p>x<select><option>1</option><option>2</option></select>y</p>", "<p>x<select>", "    <option>1</option>", "    <option>2</option>", "  </select>y</p>");
});

test("elements without an end tag end where a browser ends them", () => {
  laysOut("<ul><li>a<li>b<ul><li>c</ul></ul>", "<ul>", "  <li>a", "  <li>", "    b", "    <ul>", "      <li>c", "    </ul>", "</ul>");
  laysOut("<div><p>a<p>b<div>c</div></div>", "<div>", "  <p>a", "  <p>b", "  <div>c</div>", "</div>");
  laysOut("<table><tr><td>a<td>b<tr><th>c</table>", "<table>", "  <tr>", "    <td>a", "    <td>b", "  <tr>", "    <th>c", "</table>");
  laysOut("<dl><dt>a<dd>b</dl>", "<dl>", "  <dt>a", "  <dd>b", "</dl>");
});

test("<pre>, <textarea> and elements styled to show whitespace stay as they are", () => {
  laysOut("<div><pre>\n a <b>b\n  c</b><p>d</p></pre><p>e</p></div>", "<div>", "  <pre>\n a <b>b\n  c</b><p>d</p></pre>", "  <p>e</p>", "</div>");
  laysOut("<form><p>a</p><textarea>\n <p> </textarea></form>", "<form>", "  <p>a</p>", "  <textarea>\n <p> </textarea>", "</form>");
  laysOut('<div><div style="color:red;white-space:pre-wrap"><p>a</p> <p>b</p></div></div>', "<div>", '  <div style="color:red;white-space:pre-wrap"><p>a</p> <p>b</p></div>', "</div>");
});

test("scripts and styles are laid out in their own language, and short ones stay on their line", () => {
  laysOut(
    "<body><style>a{b:c}</style><script>if(a){b()}</script><script type='application/ld+json'>{\"a\":1}</script><script>a()</script><script src=b></script></body>",
    "<body>",
    "  <style>",
    ...indented(FORMATTERS.css("a{b:c}"), 4),
    "  </style>",
    "  <script>",
    ...indented(FORMATTERS.js("if(a){b()}"), 4),
    "  </script>",
    "  <script type='application/ld+json'>",
    "    {",
    '      "a": 1',
    "    }",
    "  </script>",
    "  <script>a()</script>",
    "  <script src=b></script>",
    "</body>",
  );
});

test("a script's strings and templates aren't indented, and other kinds of script stay as they are", () => {
  const pretty = FORMATTERS.html("<div><script>a=`b\n c`;{}\nd</script></div>");
  assert.ok(pretty.includes("`b\n c`"), pretty);
  laysOut('<div><script type="text/x-template"><p>a</p><p>b</p>\n</script></div>', "<div>", '  <script type="text/x-template"><p>a</p><p>b</p>\n</script>', "</div>");
  stays("<script><!--\nif(a){b()}<script></script>\n--></script>");
});

test("a style sheet reads as it would by itself, not as the inside of a rule", () => {
  const pretty = FORMATTERS.html("<div><style>a{b:c}d::before,e;f{g:h}</style></div>");
  assert.ok(pretty.includes("d::before,e;"), pretty);
  assert.ok(pretty.includes("\n    f"), pretty);
});

test("a script whose brackets don't match keeps every character", () => {
  const source = "<div><script>a}}}}b()</script><p>c</p></div>";
  assert.equal(FORMATTERS.html(source).replace(/\s/g, ""), source.replace(/\s/g, ""));
});

test("comments, CDATA, SVG and attributes come through unchanged", () => {
  laysOut("<div><!-- <p>\n  a --><p title='<p>  >'>b</p><svg><path/><style>a{}</style><![CDATA[<p>]]></svg></div>", "<div>", "  <!-- <p>\n  a -->", "  <p title='<p>  >'>b</p>", "  <svg><path/><style>a{}</style><![CDATA[<p>]]></svg>", "</div>");
});

test("whitespace that would move into a formatting element left open isn't added", () => {
  stays("<p><b>a</p><p>b</p>");
  stays("<table>a<tr><td>b</td></tr></table>");
  stays("<b><div>a</b>b</div>");
});

test("a page that is already on lines gets the app's indentation, and at most one blank line", () => {
  laysOut("<div>\r\n\t<p>a</p> <!-- b -->\r\n\r\n\r\n\t<p>\r\n\t\tc\r\n\t</p>\r\n</div>\r\n", "<div>", "  <p>a</p> <!-- b -->", "", "  <p>", "    c", "  </p>", "</div>");
});

test("a truncated page is laid out as far as it goes", () => {
  laysOut("<div><p>a</p><p>b", "<div>", "  <p>a</p>", "  <p>b");
  laysOut('<div><p>a</p><a href="b  ', "<div>", "  <p>a</p>", '  <a href="b  ');
  laysOut("<div><p>a</p><!-- b  ", "<div>", "  <p>a</p>", "  <!-- b  ");
  laysOut("<div><style>a{b:c;d", "<div>", "  <style>", ...indented(FORMATTERS.css("a{b:c;d"), 4));
});

test("text that isn't tags stays text, and tags that end nothing do no harm", () => {
  stays("a < b <3 </ c");
  laysOut("<div><p>a</p></span><p>b</p></div></div>", "<div>", "  <p>a</p></span>", "  <p>b</p>", "</div></div>");
});

test("very deep and very broken pages don't grow or slow down without end", () => {
  for (const source of ["<div>".repeat(100_000), "<p><b>a".repeat(20_000), "<b><div>".repeat(2_000) + "</b>".repeat(20_000)]) {
    const pretty = FORMATTERS.html(source);
    assert.equal(pretty.replace(/\s/g, ""), source);
    assert.ok(pretty.length < 1_000_000);
  }
});

test("a style sheet that ends in an open string or comment stays as it is: a line break would change it", () => {
  for (const code of ["a{b:c}d{content:'x", 'a{b:c}d{content:"x', "a{b:c}/* d", "a{b:c}d{e:url(x"]) {
    assert.ok(FORMATTERS.html(`<div><style>${code}</style></div>`).includes(`<style>${code}</style>`), code);
  }
});

test("a cell straight in a template, from where the page stays raw, doesn't count as a block", () => {
  const page = "<template><x><y></y><td></td></template>";
  assert.equal(FORMATTERS.html(page).replace(/^<template>\n {2}/, "<template>"), page);
});

test("what would end a script or style once whitespace follows it keeps that content as it is", () => {
  for (const [tag, code] of [["style", "a{b:c}</style{d:e}"], ["script", "a=1;b</scriptx/i;c=2"]]) {
    assert.ok(FORMATTERS.html(`<div><${tag}>${code}</${tag}></div>`).includes(`<${tag}>${code}</${tag}>`), code);
  }
});

test("a frame outside a frameset, which browsers skip, changes no whitespace in the text around it", () => {
  assert.equal(FORMATTERS.html("<p>a<b>c</b><frame>d</p>"), "<p>a<b>c</b><frame>d</p>");
});
