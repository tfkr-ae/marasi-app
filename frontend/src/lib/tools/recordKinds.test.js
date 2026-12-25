import { test } from "node:test";
import assert from "node:assert/strict";
import { RECORD_KINDS, isRecordKind, recordLabel, recordName, recordsOf } from "./recordKinds.js";

test("a record's name is its title, or Untitled and its kind", () => {
  assert.equal(recordName("finding", { Title: "SQL injection" }), "SQL injection");
  assert.equal(recordName("finding", { Title: "" }), "Untitled finding");
  assert.equal(recordName("testCase", {}), "Untitled test case");
});

test("the Logbook state's list for a kind", () => {
  const state = { findings: [1], testCases: [2] };
  assert.deepEqual(recordsOf(state, "finding"), [1]);
  assert.deepEqual(recordsOf(state, "testCase"), [2]);
});
