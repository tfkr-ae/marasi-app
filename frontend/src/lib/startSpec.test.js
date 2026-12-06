import { test } from "node:test";
import assert from "node:assert/strict";
import { readStartSpec } from "./startSpec.js";

test("a window's URL names its start connection and page", () => {
  assert.deepEqual(readStartSpec("?connection=remote-1a2b&page=%2Flogbook"), {
    connectionId: "remote-1a2b",
    page: "/logbook",
  });
});

test("a window opened without a spec starts on the active connection and Home", () => {
  assert.deepEqual(readStartSpec(""), { connectionId: null, page: null });
  assert.deepEqual(readStartSpec(undefined), { connectionId: null, page: null });
});

test("a start page is a path inside the app, never another origin", () => {
  for (const page of ["//evil.example/x", "https://evil.example/", "logbook", "/\\evil"]) {
    assert.equal(readStartSpec(`?page=${encodeURIComponent(page)}`).page, null, page);
  }
  assert.equal(readStartSpec("?page=%2F").page, null, "Home is no start page");
});
