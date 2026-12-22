import { test } from "node:test";
import assert from "node:assert/strict";
import { oneLine } from "./oneLine.js";

test("line and paragraph separators show as escapes, so WebKit can't break the line", () => {
  assert.equal(oneLine("/#If P=0\u2028End Sub\u2029x"), "/#If P=0%E2%80%A8End Sub%E2%80%A9x");
});

test("control characters and bidi overrides show as escapes", () => {
  assert.equal(oneLine("/a\r\nb\u0000\u0085\u202egnp.exe\u2069"), "/a%0D%0Ab%00%C2%85%E2%80%AEgnp.exe%E2%81%A9");
});

test("other text is unchanged", () => {
  for (const text of ["/a?b=c%20d", "/r.Write(\u201cx\u201d)", "/\u0645\u0631\u0627\u0633\u064a/\u{1f600}/Z\u0301", "/\ufffd"]) {
    assert.equal(oneLine(text), text);
  }
});

test("a missing value is empty", () => {
  assert.equal(oneLine(undefined), "");
  assert.equal(oneLine(null), "");
});
