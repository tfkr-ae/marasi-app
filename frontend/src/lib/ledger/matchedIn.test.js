import { Text } from "@codemirror/state";
import { test } from "node:test";
import assert from "node:assert/strict";
import { LANES, LANE_GROUPS, facetCounts, findMatches, findMatchesInSlices, hasMatches, laneCounts, laneTerms, lanesOf, linkedMatch, matchedLane, pickedLane, snippetOf, togglePicked } from "./matchedIn.js";
import { COLUMNS, LANES_PX, capsFor, withLanes } from "./columnLayout.js";

const row = (...sources) => ({ MatchedIn: sources });
const lane = (key) => LANES.findIndex((l) => l.key === key);

test("each source lands in its lane, heads and bodies by side, both message kinds together", () => {
  assert.deepEqual(lanesOf(row("request_head", "response_body", "stream_message")), [true, true, false, false, false, false, true]);
  assert.deepEqual(lanesOf(row("note")), [false, false, true, false, false, false, false]);
  assert.deepEqual(lanesOf(row("metadata")), [false, false, false, true, false, false, false], "metadata isn't the note");
  assert.deepEqual(lanesOf(row("websocket_message")), lanesOf(row("stream_message")));
  assert.deepEqual(lanesOf({}), [false, false, false, false, false, false, false]);
});

test("every matched_in source Marasi names has a lane", () => {
  const sources = LANES.flatMap((l) => l.sources).sort();
  assert.deepEqual(sources, [
    "finding", "metadata", "note", "request_body", "request_head", "response_body", "response_head",
    "stream_message", "test_case", "websocket_message",
  ]);
});

test("counts go by row, not by source, and skip rows without matched_in", () => {
  const { counts, matched } = laneCounts([row("request_head", "request_body"), row("finding", "note"), {}, row("finding"), row("metadata")]);
  assert.equal(matched, 4);
  assert.equal(counts[lane("request")], 1);
  assert.equal(counts[lane("note")], 1);
  assert.equal(counts[lane("metadata")], 1);
  assert.equal(counts[lane("finding")], 2);
  assert.equal(counts[lane("messages")], 0);
  assert.equal(hasMatches({ MatchedIn: [] }), false);
});

test("a picked lane marks the rows that matched in it and dims the rest", () => {
  const picked = togglePicked(togglePicked(new Set(), lane("messages")), lane("finding"));
  assert.equal(pickedLane(row("finding", "stream_message"), picked), lane("finding"));
  assert.equal(pickedLane(row("websocket_message"), picked), lane("messages"));
  assert.equal(pickedLane(row("response_body"), picked), -1);
  assert.equal(pickedLane(row("response_body"), new Set()), null);
  assert.deepEqual([...togglePicked(picked, lane("finding"))], [lane("messages")]);
});

test("the badges column widens by the lanes only while the results carry matched_in", () => {
  const remPx = 16;
  assert.equal(withLanes(COLUMNS, false, remPx), COLUMNS);
  const wide = withLanes(COLUMNS, true, remPx);
  assert.equal(wide.badges.min, COLUMNS.badges.min + LANES_PX / remPx);
  assert.equal(wide.path, COLUMNS.path);
  const textWidth = () => 10;
  const plain = capsFor(COLUMNS, { largest: 9, remPx, textWidth }).badges;
  const laned = capsFor(COLUMNS, { largest: 9, remPx, textWidth, lanes: true }).badges;
  assert.equal(laned - plain, LANES_PX / remPx);
});

test("the facets show Marasi's whole-result counts when it sent them, else the loaded rows'", () => {
  const rows = [row("finding"), row("finding", "note")];
  const loaded = facetCounts(rows, null);
  assert.equal(loaded.exact, false);
  assert.equal(loaded.matched, 2);
  assert.equal(loaded.counts[lane("finding")], 2);
  const whole = LANE_GROUPS.map((_, i) => ({ Count: i * 100, Capped: i === 6 }));
  const exact = facetCounts(rows, whole);
  assert.equal(exact.exact, true);
  assert.deepEqual(exact.counts, [0, 100, 200, 300, 400, 500, 600]);
  assert.equal(exact.capped[6], true);
  assert.equal(facetCounts(rows, whole.slice(1)).exact, false, "a reply that doesn't match the lanes isn't used");
});

test("laneTerms gives each lane the query's bare text and its own fields' terms", () => {
  const terms = laneTerms('admin response_body:"jwt" finding:"IDOR" test_case.tags:"owasp"');
  assert.deepEqual(terms.request, [{ text: "admin" }]);
  assert.deepEqual(terms.response, [{ text: "admin" }, { text: "jwt" }]);
  assert.deepEqual(terms.finding, [{ text: "admin" }, { text: "IDOR" }]);
  assert.deepEqual(terms.test_case, [{ text: "admin" }, { text: "owasp" }], "a tag term marks test cases");
  assert.deepEqual(laneTerms("").request, []);
});

test("matchedLane follows the row's matched_in", () => {
  assert.equal(matchedLane(row("request_body"), "request"), true);
  assert.equal(matchedLane(row("request_body"), "response"), false);
  assert.equal(matchedLane({}, "finding"), false);
});

test("findMatches finds text terms in any case and regex terms as written, merged and in order", () => {
  const text = "GET /api?Token=abc HTTP/1.1\nX: token123";
  assert.deepEqual(findMatches(text, [{ text: "token" }]), [{ from: 9, to: 14 }, { from: 31, to: 36 }]);
  assert.deepEqual(findMatches(text, [{ regex: "token\\d+", flags: "" }]), [{ from: 31, to: 39 }]);
  assert.deepEqual(findMatches(text, [{ text: "token1" }, { text: "en12" }]), [{ from: 31, to: 38 }], "overlaps merge");
  assert.deepEqual(findMatches("a.b axb", [{ text: "a.b" }]), [{ from: 0, to: 3 }], "text is literal");
  assert.deepEqual(findMatches("aaa", [{ regex: "x*", flags: "" }]), [], "empty matches are skipped");
  assert.equal(findMatches("ab ".repeat(50), [{ text: "ab" }], 10).length, 10);
});

test("findMatchesInSlices finds what findMatches does, wherever the slices end", async () => {
  const text = "aaaa Token\ntoken1 aXb\nto\nken aaa TOKEN";
  const doc = Text.of(text.split("\n"));
  const terms = [{ text: "token" }, { text: "aa" }, { text: "a" }, { regex: "o\\s+k", flags: "" }, { regex: "x*", flags: "i" }, { text: "none" }];
  for (let size = 1; size <= text.length + 1; size++) {
    for (const some of [terms, ...terms.map((term) => [term])]) {
      for (const limit of some === terms ? [1000, 1] : [1000]) assert.deepEqual(await findMatchesInSlices(doc, some, limit, { size }), findMatches(text, some, limit), `${size} ${JSON.stringify(some)}`);
    }
  }
});

test("findMatchesInSlices ends when it is cancelled", async () => {
  const controller = new AbortController();
  const found = findMatchesInSlices(Text.of(["a b"]), [{ text: "a" }], 10, { size: 1, signal: controller.signal });
  controller.abort();
  await assert.rejects(found, { name: "AbortError" });
});

test("snippetOf shows the first match on one line with some text either side", () => {
  assert.deepEqual(snippetOf("Found an\nIDOR here", [{ text: "idor" }]), { before: "Found an ", match: "IDOR", after: " here" });
  const long = `${"x".repeat(40)} IDOR ${"y".repeat(80)}`;
  const s = snippetOf(long, [{ text: "IDOR" }]);
  assert.ok(s.before.startsWith("…") && s.after.endsWith("…"));
  assert.equal(snippetOf("nothing", [{ text: "IDOR" }]), null);
});

test("linkedMatch names the first part of a finding or test case the terms match", () => {
  const finding = { Title: "Broken access", WriteUp: "The IDOR in /api/users", TreatmentPlan: "", CVSSVector: "" };
  assert.deepEqual(linkedMatch("finding", finding, [{ text: "idor" }]), { label: "Writeup", before: "The ", match: "IDOR", after: " in /api/users" });
  assert.equal(linkedMatch("finding", finding, [{ text: "xss" }]), null);
  assert.equal(linkedMatch("finding", finding, []), null);
  assert.equal(linkedMatch("test_case", { Title: "Login", Tags: ["owasp", "auth"] }, [{ text: "owasp" }]).label, "Tags");
});
