import test from "node:test";
import assert from "node:assert/strict";
import { FORMATTERS } from "./formatters.js";

/** Checks how `source` is laid out, and that prettifying it again changes nothing. */
function laysOut(source, ...expected) {
  const pretty = FORMATTERS.css(source);
  assert.equal(pretty, expected.join("\n"));
  assert.equal(FORMATTERS.css(pretty), pretty);
}

test("minified CSS gets a line per rule and declaration", () => {
  laysOut('@charset "a";a{color:red;margin:0 auto}@media (min-width:1px){b{top:0}}c{}', '@charset "a";', "a {", "  color: red;", "  margin: 0 auto", "}", "@media (min-width:1px) {", "  b {", "    top: 0", "  }", "}", "c {}");
});

test("a selector list gets a line per selector, a value or an at-rule doesn't", () => {
  laysOut("a,b>c, d:not(e,f){margin:a,b}@media g,h{}", "a,", "b > c,", "d:not(e,f) {", "  margin: a, b", "}", "@media g,h {}");
});

test("whitespace that is a combinator or part of a value is kept", () => {
  laysOut("a  .b{margin:1px\t-2px;width:calc(1px  +  2px)}", "a .b {", "  margin: 1px -2px;", "  width: calc(1px  +  2px)", "}");
  laysOut("a.b:hover{c:d!important}", "a.b:hover {", "  c: d !important", "}");
});

test("a selector's combinators get a space on each side, what looks like one doesn't", () => {
  laysOut("a>b+c~d,>e{}", "a > b + c ~ d,", "> e {}");
  laysOut("a[b~=c]>d:not(e>f){}", "a[b~=c] > d:not(e>f) {}");
  laysOut("a{b:c>d;e:f+g}", "a {", "  b: c>d;", "  e: f+g", "}");
  // `+1` is one token, and `-->` another.
  laysOut("a+1{}a-->b{}", "a+1 {}", "a-->b {}");
});

test("a colon is followed by a space in a declaration, not in a selector", () => {
  laysOut("a{b:c;d:hover{e:f}&:g{}}", "a {", "  b: c;", "  d:hover {", "    e: f", "  }", "  &:g {}", "}");
  laysOut("a{b:;*c:d;filter:progid:x.y(z=0)}", "a {", "  b:;", "  *c: d;", "  filter: progid:x.y(z=0)", "}");
});

test("a value's commas are followed by a space, except where the text could be read", () => {
  laysOut("a{b:rgba(0,0,0,.5),c(d(e,f),g)}", "a {", "  b: rgba(0, 0, 0, .5), c(d(e, f), g)", "}");
  laysOut("a{b:c(var(--d,e,f),g);h:env(i,j)}", "a {", "  b: c(var(--d,e,f), g);", "  h: env(i,j)", "}");
  laysOut("@media a(b,c),d{}", "@media a(b,c),d {}");
});

test("a declaration cut short stays as it is written", () => {
  laysOut("a{b:c;d:e,f(g,h)", "a {", "  b: c;", "  d:e,f(g,h)");
  laysOut("a>b", "a>b");
});

test("no space goes after an escape that would take it in", () => {
  laysOut("a\\31{b:\\32!important}\\33>c{}", "a\\31{", "  b: \\32!important", "}", "\\33> c {}");
});

test("an unquoted url() is one token, whatever is in it", () => {
  laysOut("a{b:url(data:x;{/*'\"\\));c:url( 'd;)' )}", "a {", "  b: url(data:x;{/*'\"\\));", "  c: url( 'd;)' )", "}");
  laysOut("a{b:u\\72l(;{);c:d}", "a {", "  b: u\\72l(;{);", "  c: d", "}");
});

test("a custom property's value stays as it is", () => {
  laysOut("a{--b:{c:d;e:f}  g ;--h: ;--i:j  }", "a {", "  --b:{c:d;e:f}  g ;", "  --h: ;", "  --i:j", "}");
});

test("strings and comments come through unchanged", () => {
  laysOut("a{b:'c;  }\\\n  d';/* e;  }\n f */g:h}", "a {", "  b: 'c;  }\\\n  d';/* e;  }\n f */", "  g: h", "}");
});

test("an escape keeps the whitespace that ends it, and gets none", () => {
  laysOut(".\\31  a{b:c}", ".\\31  a {", "  b: c", "}");
  laysOut("a{font-family:\\5b8b\\4f53}b{}", "a {", "  font-family: \\5b8b\\4f53}", "b {}");
});

test("style sheets that are already on lines keep them, and one blank line between them", () => {
  laysOut("a {\r\n\tb: c;\r\n}\r\n\r\n\r\nd,\r\ne { }\r\n", "a {", "  b: c;", "}", "", "d,", "e {}");
});

test("truncated and invalid CSS is laid out as far as it goes", () => {
  laysOut("a{b:c;d:'e;  ", "a {", "  b: c;", "  d:'e;  ");
  laysOut("a{b:url(c;  ", "a {", "  b:url(c;  ");
  laysOut("a{b:'c\n;d:e}}f{", "a {", "  b: 'c", "  ;", "  d: e", "}", "}f {");
  // Without its line break, this string would be whole.
  laysOut("a:'b\n", "a:'b\n");
});
