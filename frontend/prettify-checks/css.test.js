import test from "node:test";
import assert from "node:assert/strict";
import { cssDifference } from "./css.js";

test("whitespace may come and go around braces and semicolons, and after a selector list's commas", () => {
  assert.equal(cssDifference("a,b{c:d;e:f}", "a,\nb{\n  c:d;\n  e:f\n}\n"), null);
  assert.equal(cssDifference("a{/*b*/c:d}", "a{/*b*/\n  c:d\n}"), null);
});

test("whitespace that CSS reads is a difference", () => {
  assert.match(cssDifference("a .b{}", "a.b{}"), /ahead of token 1 /);
  assert.match(cssDifference("a.b{}", "a .b{}"), /ahead of token 1 /);
  assert.match(cssDifference("a{b:c,d}", "a{b:c, d}"), /ahead of token 6 /);
  assert.match(cssDifference("@media a,b{}", "@media a,\nb{}"), /ahead of token 3 /);
  assert.match(cssDifference("a{b:c(1  2)}", "a{b:c(1 2)}"), /ahead of token 6 /);
  assert.match(cssDifference("a{--b:{c}}", "a{--b:{ c}}"), /ahead of token 5 /);
});

test("a changed token is a difference", () => {
  assert.match(cssDifference("a{b:'c  d'}", "a{b:'c d'}"), /token 4 was/);
  assert.match(cssDifference("a{b:url(c d)}", "a{b:url(c  d)}"), /token 4 was/);
  assert.match(cssDifference("a{b:1 2}", "a{b:12}"), /token 4 was/);
});
