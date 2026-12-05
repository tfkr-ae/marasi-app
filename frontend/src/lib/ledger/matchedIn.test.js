import { test } from "node:test";
import assert from "node:assert/strict";
import { LANES, LANE_GROUPS, facetCounts, hasMatches, laneCounts, lanesOf, pickedLane, togglePicked } from "./matchedIn.js";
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
