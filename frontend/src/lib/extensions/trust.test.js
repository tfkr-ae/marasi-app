import { test } from "node:test";
import assert from "node:assert/strict";
import { superseded } from "../service/errors.js";
import {
  approvedDate,
  canRevokeRig,
  matchingInstalledRigs,
  revokeApprovalPrompt,
  revokeRefusal,
  shortDigest,
} from "./trust.js";

test("shortDigest keeps the first 12 hex characters and handles empty input", () => {
  assert.equal(shortDigest("4f93c719962423cfc89f4f7c9f5d5133"), "4f93c7199624");
  assert.equal(shortDigest(""), "");
});

test("approvedDate formats valid ISO timestamps and returns empty for invalid ones", () => {
  assert.ok(approvedDate("2026-12-30T15:21:15Z").length > 0);
  assert.equal(approvedDate(""), "");
  assert.equal(approvedDate("not-a-date"), "");
});

test("canRevokeRig allows approved installed rigs and excludes untrusted, removed, development and library items", () => {
  const digest = "a".repeat(64);
  assert.equal(canRevokeRig({ id: "1", digest, status: "enabled", development: false }), true);
  assert.equal(canRevokeRig({ id: "1", digest, status: "disabled", development: false }), true);
  assert.equal(canRevokeRig({ id: "1", digest, status: "error", development: false }), true);
  assert.equal(canRevokeRig({ id: "1", digest, status: "untrusted", development: false }), false);
  assert.equal(canRevokeRig({ id: "1", digest, status: "removed", development: false }), false);
  assert.equal(canRevokeRig({ id: "1", digest, status: "enabled", development: true }), false);
  assert.equal(canRevokeRig({ packageId: "tfkr/lib", digest }), false);
  assert.equal(canRevokeRig({ id: "1", digest: "", status: "enabled" }), false);
});

test("matchingInstalledRigs returns non-removed installations with the same digest", () => {
  const d1 = "1".repeat(64);
  const d2 = "2".repeat(64);
  const installed = [
    { id: "a", name: "One", digest: d1, status: "enabled" },
    { id: "b", name: "Gone", digest: d1, status: "removed" },
    { id: "c", name: "Two", digest: d2, status: "disabled" },
  ];
  assert.deepEqual(
    matchingInstalledRigs(d1, installed).map((r) => r.id),
    ["a"],
  );
  assert.deepEqual(matchingInstalledRigs("", installed), []);
});

test("revokeApprovalPrompt explains both open-project stop and other-project re-approval, escapes HTML and calls onConfirm", () => {
  let confirmed = 0;
  const pkgModal = revokeApprovalPrompt({
    kind: "package",
    label: "<img src=x>",
    onConfirm: () => confirmed++,
  });
  assert.equal(pkgModal.type, "confirm");
  assert.equal(pkgModal.title, "Revoke approval for &lt;img src=x&gt;?");
  assert.match(pkgModal.body, /Stops this version if it is running in the open project/);
  assert.match(pkgModal.body, /Other projects using it will ask for approval again/);
  assert.equal(pkgModal.buttonTextConfirm, "Revoke");
  pkgModal.response(false);
  assert.equal(confirmed, 0);
  pkgModal.response(true);
  assert.equal(confirmed, 1);

  const cpModal = revokeApprovalPrompt({ kind: "checkpoint", onConfirm: () => confirmed++ });
  assert.equal(cpModal.title, "Revoke Checkpoint script approval?");
  assert.match(cpModal.body, /Stops this script if it is running in the open project/);
  assert.match(cpModal.body, /Other projects using it will ask for approval again/);
  cpModal.response(true);
  assert.equal(confirmed, 2);
});

test("revokeRefusal words already-revoked, generic errors, and drops superseded", () => {
  assert.equal(revokeRefusal(superseded("DELETE /rigs/trust/abc")), null);
  assert.deepEqual(revokeRefusal(Object.assign(new Error("gone"), { code: "not_found" })), {
    kind: "warning",
    text: "Approval already revoked",
  });
  assert.deepEqual(
    revokeRefusal(Object.assign(new Error("fail"), { code: "internal", body: { message: "disk full" } })),
    { kind: "error", text: "Approval not revoked: disk full" },
  );
  assert.deepEqual(revokeRefusal(new Error("plain")), { kind: "error", text: "Approval not revoked" });
});
