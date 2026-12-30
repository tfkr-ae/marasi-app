import { test } from "node:test";
import assert from "node:assert/strict";
import { ServiceError, superseded } from "../service/errors.js";
import { deletionFailure } from "./deletion.js";

const refused = (code, ids = []) => new ServiceError(`DELETE /x: ${code}${ids.length ? ` (${ids.join(", ")})` : ""}: no`, { code, ids });
const text = (kind, outcome) => {
  const failure = deletionFailure(kind, outcome);
  return failure && [failure.kind, failure.message];
};

test("a refused delete says why, and what was deleted before it", () => {
  const active = { error: refused("run_active") };
  assert.deepEqual(text("run", active), ["neutral", "Cancel the run before deleting it"]);
  assert.deepEqual(text("run", { ...active, deleted: 300 }), [
    "warning",
    "Deleted 300 requests, but not the run. Cancel the run before deleting it",
  ]);
  assert.deepEqual(text("template", { error: refused("template_has_active_run"), deleted: 1 }), [
    "warning",
    "Deleted 1 request, but not the template. Cancel the template's runs before deleting it",
  ]);
  const changed = { error: refused("runs_changed") };
  assert.deepEqual(text("run", changed), ["neutral", "The run changed. Delete it again"]);
  assert.deepEqual(text("template", changed), ["neutral", "The template's runs changed. Delete it again"]);
  const launching = { error: refused("launch_pending", ["p1", "p2"]) };
  assert.deepEqual(text("run", launching), ["warning", "2 pairs are still launching; nothing was deleted"]);
  assert.deepEqual(text("template", { ...launching, deleted: 5 }), [
    "warning",
    "Deleted 5 requests, but not the template. 2 pairs are still launching",
  ]);
});

test("a failed delete names the step that failed and keeps its error", () => {
  const error = refused("internal");
  assert.deepEqual(deletionFailure("run", { error }), { kind: "error", message: "Failed to delete the run", error });
  assert.equal(deletionFailure("template", { error, requestsFailed: true }).message, "Failed to delete the template's requests");
  assert.equal(deletionFailure("template", { error, deleted: 5, requestsFailed: true }).message, "Deleted 5 requests, but not the template");
});

test("a superseded delete, or one that worked, has nothing to report", () => {
  assert.equal(deletionFailure("run", { error: superseded("a delete"), deleted: 5 }), null);
  assert.equal(deletionFailure("run", { error: null, deleted: 5 }), null);
});
