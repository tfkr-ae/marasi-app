import test from "node:test";
import assert from "node:assert/strict";
import { jsonDifference, jsonTokens } from "./json.js";

test("JSON tokens keep their spelling and leave out the whitespace between them", () => {
  assert.deepEqual(jsonTokens('{"a b": [1.0, -2E+3, true]}'), ["{", '"a b"', ":", "[", "1.0", ",", "-2E+3", ",", "true", "]", "}"]);
  assert.deepEqual(jsonTokens("tr ue"), ["t", "r", "u", "e"]);
});

test("a difference is reported for changed tokens, not for added whitespace", () => {
  assert.equal(jsonDifference('{"a":1}', '{\n  "a": 1\n}'), null);
  assert.match(jsonDifference("[1 000]", "[1000]"), /token 1 /);
  assert.match(jsonDifference("[1.0]", "[1]"), /token 1 /);
  assert.match(jsonDifference('["a b"]', '["ab"]'), /token 1 /);
  assert.match(jsonDifference("[1,2]", "[1,2"), /token 4 /);
  assert.match(jsonDifference("[1", "[1]"), /token 2 /);
});
