import test from "node:test";
import assert from "node:assert/strict";
import { cutDifference, jsDifference, literalRanges, metadataOf, readJs } from "./js.js";

const difference = (code, pretty, goal = "script") => jsDifference(readJs(code, goal), pretty, goal);

test("a difference is reported for another tree or comment, not for whitespace", () => {
  assert.equal(difference("a;b/*c*/", "a;\n  b /*c*/"), null);
  assert.match(difference("function f(){return 1}", "function f(){return\n1}"), /body/);
  assert.match(difference("a\n++b", "a++b"), /unreadable/);
  assert.match(difference("a`b c`", "a`b  c`"), /TemplateElement/);
  assert.match(difference("/a b/", "/a  b/"), /was/);
  assert.match(difference("a;/*b c*/", "a;/*b  c*/"), /comments/);
});

test("strict code is read as strict", () => {
  readJs("with(a)b", "script");
  assert.throws(() => readJs("with(a)b", "strict"));
  assert.throws(() => readJs("import 'a'", "script"));
  readJs("import 'a'", "module");
});

test("a cut may change whitespace around a literal, not in it", () => {
  const text = "f(`a ${ b } c`, 'd e')";
  const ranges = literalRanges(readJs(text, "script"));
  assert.deepEqual(ranges, [[2, 14], [16, 21]]);
  assert.equal(cutDifference(text, ranges, 19, (code) => code.replace("(`", "(\n`")), null);
  assert.equal(cutDifference(text, ranges, 19, (code) => ` ${code}`), "prettifying again changes it");
  assert.equal(cutDifference(text, ranges, 19, (code) => code), null);
  assert.match(cutDifference(text, ranges, 9, (code) => code.replace("${ ", "${")), /changed "`a/);
  assert.equal(cutDifference(text, ranges, 9, () => "f"), "more than whitespace changed");
});

test("a test262 file's goals come from its flags, in either way of writing them", () => {
  const file = (meta) => metadataOf(`// c\n/*---\n${meta}\n---*/\na`);
  assert.deepEqual(file("description: x").goals, ["script", "strict"]);
  assert.deepEqual(file("flags: [module, async]").goals, ["module"]);
  assert.deepEqual(file("flags: [onlyStrict]").goals, ["strict"]);
  assert.deepEqual(file("flags:\n  - noStrict\ndescription: |\n  - module").goals, ["script"]);
  assert.deepEqual(file("features: [a, b-c]\nflags:\n  - async\n  - raw"), { goals: ["script"], features: ["a", "b-c"], invalid: false });
  assert.equal(file("negative:\n  phase: parse\n  type: SyntaxError").invalid, true);
  assert.equal(file("negative:\n  phase: runtime\n  type: Test262Error").invalid, false);
});
