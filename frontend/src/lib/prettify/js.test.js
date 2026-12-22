import test from "node:test";
import assert from "node:assert/strict";
import { FORMATTERS } from "./formatters.js";

const lines = (...all) => all.join("\n");

/** Checks how `source` is laid out, and that prettifying it again changes nothing. */
function laysOut(source, ...expected) {
  const pretty = FORMATTERS.js(source);
  assert.equal(pretty, lines(...expected));
  assert.equal(FORMATTERS.js(pretty), pretty);
}

test("minified JavaScript gets a line per statement, property and declaration", () => {
  laysOut(
    "!function(a){var b=1,c={d:1,e(){}};if(a)b();else{c()}return a?b:c}(this);",
    "!function(a){",
    "  var b=1,",
    "    c={",
    "      d:1,",
    "      e(){}",
    "    };",
    "  if(a)b();",
    "  else{",
    "    c()",
    "  }",
    "  return a?b:c",
    "}(this);",
  );
});

test("a for loop's head stays on its line", () => {
  laysOut("for(;;){}for(var i=0,n=2;i<n;i++)a();", "for(;;){}", "for(var i=0,n=2;i<n;i++)a();");
});

test("a switch gets a line per case, its statements under it", () => {
  laysOut("switch(a){case 1:case b?2:3:c();break;default:{d()}}e", "switch(a){", "  case 1:", "  case b?2:3:", "    c();", "    break;", "  default:{", "    d()", "  }", "}", "e");
});

test("a class gets a line per member, private names whole", () => {
  laysOut("class A extends B{#a=1;static{x()}get b(){return this.#a}async*c(){}}d", "class A extends B{", "  #a=1;", "  static{", "    x()", "  }", "  get b(){", "    return this.#a", "  }", "  async*c(){}", "}", "d");
});

test("a statement that ends with a block keeps its next part beside it", () => {
  laysOut("try{a()}catch(e){}finally{b()}do{c()}while(d);", "try{", "  a()", "}catch(e){}finally{", "  b()", "}", "do{", "  c()", "}while(d);");
});

test("a line break that ends a statement is kept, and none is added where one would end it", () => {
  laysOut("a\nb\n++c\nreturn\nd", "a", "b", "++c", "return", "d");
  laysOut("x=function(){}\n(y)", "x=function(){}", "  (y)");
  laysOut("x={}++y", "x={}++y");
});

test("source that is already on lines keeps them, and one blank line between them", () => {
  laysOut("a();\r\n\r\n\r\n    b(\r\n1,\r\n  2)\r\n   .c()\r\n", "a();", "", "b(", "  1,", "  2)", "  .c()");
});

test("whitespace that keeps two tokens apart is kept", () => {
  laysOut("a + +b;c  in\td", "a + +b;", "c in d");
  laysOut("# a", "# a");
  laysOut("1 .a", "1 .a");
});

test("a slash is a regular expression or a division by what comes before it", () => {
  // What follows a slash shows how it was read: a `{` in a regular expression stays.
  for (const regex of ["a=/;{/", "if(a)/;{/.b", "return/;{/", "a=>{}\n/;{/", "var a\n/;{/", "break a\n/;{/", "x=typeof/[/;{]/", "(/;{/)", "function*a(){yield/;{/}"]) {
    assert.ok(FORMATTERS.js(regex).includes("/;{/") || FORMATTERS.js(regex).includes("/[/;{]/"), regex);
  }
  for (const division of ["a/{b}/c", "a()/{b}/c", "a[0]/{b}/c", "x={}/{b}/c", "a++/{b}/c", "this/{b}/c", "a.return/{b}/c", "(function(){}/{b}/c)", "yield/{b}/c"]) {
    assert.match(FORMATTERS.js(division), /\/\{\n +b\n *\}\/c/, division);
  }
});

test("strings, templates, comments and regular expressions come through unchanged", () => {
  for (const literal of ["'a;  {b'", '"\\";  {"', "`a;  {${ {b:1,  c:`}  ${ d }`} }  `", "/a;  {[/]  /giu", "/* a;  {\n  b */"]) {
    assert.ok(FORMATTERS.js(`{x(${literal});y}`).includes(literal), literal);
  }
  laysOut("a();// b;  {\nc();/* d */e", "a(); // b;  {".replace("; //", ";//"), "c();/* d */", "e");
});

test("names with unicode escapes are single tokens, and never keywords", () => {
  laysOut("\\u0061b;v\\u{61}r=1,\\u{62}c", "\\u0061b;", "v\\u{61}r=1,", "  \\u{62}c");
  laysOut("a.\\u{62}/{c}/d", "a.\\u{62}/{", "  c", "}/d");
});

test("a hashbang stays the first line, and one that isn't first stays invalid", () => {
  laysOut("#!/usr/bin/env node;{\na;b", "#!/usr/bin/env node;{", "a;", "b");
  laysOut(" #!a", " #!a");
});

test("no line break goes ahead of -->, which would make it a comment", () => {
  laysOut("a;-->b", "a;-->b");
  laysOut("a\n--> b;  {\nc;d", "a", "--> b;  {", "c;", "d");
});

test("where a script and a module read the text differently, the rest stays as it is", () => {
  laysOut("a;await /b;{/ c;  d", "a;", "await /b;{/ c;  d");
  laysOut("a;b<!--c('\nd;  e", "a;", "b<!--c('", "d;  e");
  laysOut("async function a(){await/;{/;b}", "async function a(){", "  await/;{/;", "  b", "}");
});

test("a non-breaking space or a line separator stays where it is", () => {
  laysOut("a;\u00a0b;\u2028c", "a;\u00a0", "b;\u2028", "c");
});

test("truncated JavaScript is laid out as far as it goes", () => {
  laysOut("a();if(b){c('d;  e", "a();", "if(b){", "  c('d;  e");
  laysOut("{a=`b  ${c;  ", "{", "  a=`b  ${c;  ");
  laysOut("{a=/b;  {", "{", "  a=/b;  {");
  laysOut("{a}/* b;  ", "{", "  a", "}/* b;  ");
});

test("invalid JavaScript keeps every character", () => {
  laysOut("a}b)c]{d(e}f", "a}b)c]{", "  d(e", "}f");
  laysOut("a='b\nc;d", "a='b", "c;", "d");
});

test("very deep JavaScript stops indenting instead of growing without end", () => {
  const deep = "{".repeat(100_000);
  const pretty = FORMATTERS.js(deep);
  assert.equal(pretty.replace(/\s/g, ""), deep);
  assert.ok(pretty.length < 30_000_000);
});
