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
  assert.match(cssDifference("@media a,b{}", "@media a,\nb{}"), /ahead of token 3 /);
  assert.match(cssDifference("a{b:c(1  2)}", "a{b:c(1 2)}"), /ahead of token 6 /);
  assert.match(cssDifference("a{--b:{c}}", "a{--b:{ c}}"), /ahead of token 5 /);
});

test("whitespace may be added, not taken away, where CSS ignores it", () => {
  for (const [text, pretty] of [
    ["a{b:c,d}", "a {b: c, d}"],
    ["a{b:c!important}", "a{b:c !important}"],
    ["a{b:c(d,e(f,g))}", "a{b:c(d, e(f, g))}"],
    ["a>b+c~d{}", "a > b + c ~ d{}"],
    ["a{*b:c}", "a{*b: c}"],
  ]) {
    assert.equal(cssDifference(text, pretty), null, pretty);
  }
  assert.match(cssDifference("a{b: c}", "a{b:c}"), /ahead of token 4 /);
  assert.match(cssDifference("a{b:c, d}", "a{b:c,d}"), /ahead of token 6 /);
  assert.match(cssDifference("a > b{}", "a >b{}"), /ahead of token 2 /);
});

test("the same whitespace is a difference where CSS could read it", () => {
  for (const [text, pretty] of [
    ["a{b:hover{}}", "a{b: hover{}}"],
    ["a{b:c+d}", "a{b:c + d}"],
    ["a{b:var(--c,d)}", "a{b:var(--c, d)}"],
    ["a{b:c(var(--d,e))}", "a{b:c(var(--d, e))}"],
    ["a{--b:c,d}", "a{--b:c, d}"],
    ["a{--b:c}", "a{--b: c}"],
    ["a{b:c}", "a{b :c}"],
    ["a{b:c,d", "a{b:c, d"],
    ["a:b(c>d){}", "a:b(c > d){}"],
    ["@media (a:b){}", "@media (a: b){}"],
    ["@media a>b{}", "@media a > b{}"],
  ]) {
    assert.match(cssDifference(text, pretty) ?? "", /the whitespace ahead of/, pretty);
  }
});

test("a changed token is a difference", () => {
  assert.match(cssDifference("a{b:'c  d'}", "a{b:'c d'}"), /token 4 was/);
  assert.match(cssDifference("a{b:url(c d)}", "a{b:url(c  d)}"), /token 4 was/);
  assert.match(cssDifference("a{b:1 2}", "a{b:12}"), /token 4 was/);
});
