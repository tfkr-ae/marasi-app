import { test } from "node:test";
import assert from "node:assert/strict";
import { filterRecordOptions, recordOptions } from "./selectRecordOptions.js";

test("recordOptions HTML-escapes titles for Skeleton Autocomplete while keeping rawLabel for filtering", () => {
  const records = [
    { ID: "1", Title: "SQLi & Auth bypass", Requests: [] },
    { ID: "2", Title: "XSS via <img src=x onerror=alert(1)>", Requests: [] },
    { ID: "3", Title: "<script> in search", Requests: ["req-1"] },
  ];

  const linkOpts = recordOptions(records, "req-1", "link");
  assert.equal(linkOpts.length, 2);
  assert.equal(linkOpts[0].ID, "2");
  assert.equal(linkOpts[0].label, "1 - XSS via &lt;img src=x onerror=alert(1)&gt;");
  assert.equal(linkOpts[0].rawLabel, "1 - XSS via <img src=x onerror=alert(1)>");
  assert.equal(linkOpts[1].label, "2 - SQLi &amp; Auth bypass");

  // Filtering matches the raw title, not HTML entities.
  assert.deepEqual(
    filterRecordOptions(linkOpts, "<img").map((o) => o.ID),
    ["2"],
  );
  assert.deepEqual(
    filterRecordOptions(linkOpts, "sqli & auth").map((o) => o.ID),
    ["1"],
  );
  assert.deepEqual(
    filterRecordOptions(linkOpts, "&lt;img").map((o) => o.ID),
    [],
  );

  // Unlink mode includes only records already linked to the request and escapes their titles too.
  const unlinkOpts = recordOptions(records, "req-1", "unlink");
  assert.equal(unlinkOpts.length, 1);
  assert.equal(unlinkOpts[0].ID, "3");
  assert.equal(unlinkOpts[0].label, "1 - &lt;script&gt; in search");
  assert.deepEqual(
    filterRecordOptions(unlinkOpts, "<script>").map((o) => o.ID),
    ["3"],
  );
});
