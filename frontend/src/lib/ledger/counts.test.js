import { test } from "node:test";
import assert from "node:assert/strict";
import { deletionText, evidenceText, formatCount, linkedText, matchCountText, matchNoun, plural, requestCount, totalDeletionCounts, unchangedText } from "./counts.js";

test("a count reads as a number, 100,000+ past the cap, a dash when unknown and ! when invalid", () => {
  assert.equal(matchCountText({ count: 1234, capped: false }), "1,234");
  assert.equal(matchCountText({ count: 100000, capped: true }), "100,000+");
  assert.equal(matchCountText(null), "–");
  assert.equal(matchCountText(undefined), "…");
  assert.equal(matchCountText({ error: "expected a value" }), "!");
  assert.equal(formatCount(100000, true), "100,000+");
});

test("plurals name one thing or many", () => {
  assert.equal(requestCount(1), "1 request");
  assert.equal(requestCount(1200), "1,200 requests");
  assert.equal(plural(2, "match", "matches"), "2 matches");
  assert.equal(matchNoun(1), "match");
  assert.equal(matchNoun(1, true), "matches");
  assert.equal(matchNoun(0), "matches");
});

test("a ⌘A change that touched nothing says why, for one, many or an uncounted selection", () => {
  assert.equal(
    unchangedText({ type: "highlight", name: "Red" }, 1200),
    'All 1,200 matching requests were already highlighted "Red"',
  );
  assert.equal(unchangedText({ type: "clear-highlight" }, 1200), "None of the 1,200 matching requests had a highlight");
  assert.equal(unchangedText({ type: "clear-highlight" }, 1), "The matching request had no highlight");
  assert.equal(unchangedText({ type: "clear-notes" }, null), "None of the matching requests had a note");
  assert.equal(unchangedText({ type: "add-to-launchpad", name: "Login" }, 3), 'All 3 matching requests were already in "Login"');
  assert.equal(unchangedText({ type: "remove-from-launchpad", name: "Login" }, 3), 'None of the 3 matching requests were in "Login"');
  assert.equal(
    unchangedText({ type: "link", noun: "finding", name: "IDOR" }, 1),
    'The matching request was already linked to finding "IDOR"',
  );
  assert.equal(
    unchangedText({ type: "unlink", noun: "test case", name: "Auth" }, 40),
    'None of the 40 matching requests were linked to test case "Auth"',
  );
  assert.equal(unchangedText({ type: "delete" }, 0), "No matching requests to change");
});

test("a change to picked requests that touched nothing drops \"matching\"", () => {
  assert.equal(
    unchangedText({ type: "link", noun: "finding", name: "IDOR" }, 3, "request"),
    'All 3 requests were already linked to finding "IDOR"',
  );
  assert.equal(
    unchangedText({ type: "unlink", noun: "test case", name: "Auth" }, 1, "request"),
    'The request wasn\'t linked to test case "Auth"',
  );
});

test("a link or unlink says how many requests it changed and which record", () => {
  assert.equal(
    linkedText({ type: "link", noun: "finding", name: "IDOR" }, 3),
    'Linked 3 requests to finding "IDOR"',
  );
  assert.equal(
    linkedText({ type: "unlink", noun: "test case", name: "Auth" }, 1),
    'Unlinked 1 request from test case "Auth"',
  );
});

test("a deletion names its requests and evidence, and still says the requests go when they weren't counted", () => {
  const text = (count, evidence, capped = false) => deletionText("this run", { count, capped, evidence });
  assert.equal(
    text(4812, 2),
    "Delete this run and its 4,812 requests? 2 of them are evidence in a finding. This can't be undone.",
  );
  assert.equal(text(8, 0), "Delete this run and its 8 requests? This can't be undone.");
  assert.equal(text(8, null), "Delete this run and its 8 requests? This can't be undone.");
  assert.equal(text(1, 1), "Delete this run and its 1 request? 1 of them is evidence in a finding. This can't be undone.");
  assert.equal(text(100000, 0, true), "Delete this run and its 100,000+ requests? This can't be undone.");
  assert.equal(text(0, 0), "Delete this run? This can't be undone.");
  assert.equal(text(null, null), "Delete this run and its requests? This can't be undone.");
  assert.equal(evidenceText(0), "");

  // A template's runs are counted one by one and asked about once.
  const runs = (...all) => deletionText('"Login"', totalDeletionCounts(all));
  const counted = { count: 300, capped: false, evidence: 1 };
  assert.equal(
    runs(counted, { count: 0, capped: false, evidence: 0 }, { count: 12, capped: false, evidence: 1 }),
    `Delete "Login" and its 312 requests? 2 of them are evidence in a finding. This can't be undone.`,
  );
  assert.equal(
    runs(counted, { count: 100000, capped: true, evidence: 0 }),
    `Delete "Login" and its 100,300+ requests? 1 of them is evidence in a finding. This can't be undone.`,
  );
  assert.equal(runs(counted, { count: null, capped: false, evidence: null }), `Delete "Login" and its requests? This can't be undone.`);
  assert.equal(runs(), `Delete "Login"? This can't be undone.`);
});
