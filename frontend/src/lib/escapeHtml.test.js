import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml } from "./escapeHtml.js";

test("escapes HTML special characters in order without double-escaping", () => {
  assert.equal(
    escapeHtml(`<img src="x" onerror='alert(1)'> & co`),
    "&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp; co",
  );
  assert.equal(escapeHtml("&lt;already&gt;"), "&amp;lt;already&amp;gt;");
});

test("coerces nullish and non-string values safely", () => {
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(undefined), "");
  assert.equal(escapeHtml(42), "42");
  assert.equal(escapeHtml("plain text"), "plain text");
});
