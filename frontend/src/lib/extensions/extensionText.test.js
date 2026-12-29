import { test } from "node:test";
import assert from "node:assert/strict";
import { superseded } from "../service/errors.js";
import { approvalWarns, exfiltrates, permissionRows, permissionText, refusal, savedText, shortName, stripsOf } from "./extensionText.js";

test("the state strip says what an extension waits for, or its error", () => {
  assert.deepEqual(stripsOf({ status: "enabled" }), []);
  assert.deepEqual(stripsOf({ status: "disabled" }), []);
  assert.deepEqual(stripsOf({ status: "untrusted" }).map((s) => [s.key, s.text]), [["approval", "Needs approval"]]);
  assert.deepEqual(stripsOf({ status: "error", error: "hooks.lua:18: oops" }).map((s) => [s.key, s.text]), [["error", "hooks.lua:18: oops"]]);
  assert.equal(stripsOf({ status: "error", error: "" })[0].text, "Didn't load");
  // It says that they differ, never which is newer.
  assert.deepEqual(stripsOf({ status: "untrusted", differsFromLibrary: true }).map((s) => s.text), ["Needs approval", "Differs from library"]);
  const keyless = { status: "enabled", differsFromLibrary: true, savedKeys: [], manifest: { secrets: [{ key: "K", label: "API key" }] } };
  assert.deepEqual(stripsOf(keyless).map((s) => s.key), ["keys", "library"]);
  const newer = { status: "enabled", manifest: { clients: { "marasi-app": { ui: "assets/index.html", sdk: 9 } } } };
  assert.deepEqual(stripsOf(newer).map((s) => [s.key, s.text]), [["interface", "Needs a newer Marasi App"]]);
  const starts = (background, status = "enabled") => ({ status, manifest: { clients: { "marasi-app": { ui: "assets/index.html", sdk: 1, background } } } });
  assert.deepEqual(stripsOf(starts(true), { held: true }).map((s) => [s.key, s.text]), [["held", "Interface not started: Marasi App stopped while it ran"]]);
  for (const ext of [starts(false), starts(true, "disabled")]) assert.deepEqual(stripsOf(ext, { held: true }), []);
  const whenOff = (extension) => stripsOf(extension, { held: true, interfacesOff: true }).map((s) => s.text);
  assert.deepEqual([starts(true), starts(false, "disabled"), { status: "enabled" }, newer].map(whenOff), [["Interfaces are off"], ["Interfaces are off"], [], ["Needs a newer Marasi App"]]);
});

test("the state strip says which API key isn't set, once nothing else is in the way", () => {
  const texts = (status, savedKeys) => {
    const manifest = { secrets: [{ key: "A", label: "Archive key" }, { key: "B", label: "Mail key" }] };
    return stripsOf({ status, error: "", manifest, savedKeys }).map((s) => s.text);
  };
  assert.deepEqual(texts("enabled", ["B"]), ["Archive key not set"]);
  assert.deepEqual(texts("disabled", []), ["2 API keys not set"]);
  assert.deepEqual(texts("enabled", ["A", "B"]), []);
  assert.deepEqual(texts("untrusted", []), ["Needs approval"]);
  assert.deepEqual(texts("error", []), ["Didn't load"]);
});

test("saved data reads as its documents, its size and whether settings were saved", () => {
  assert.equal(savedText({ documents: 0, bytes: 0, settings: false }), "");
  assert.equal(savedText({ documents: 1, bytes: 24 * 1024, settings: false }), "1 document, 24.0 KB");
  assert.equal(savedText({ documents: 2, bytes: 10, settings: true }), "2 documents, 10 B and settings");
  assert.equal(savedText({ documents: 0, bytes: 0, settings: true }), "Settings");
});

test("a long name is cut to 32 characters, so that what follows it shows", () => {
  assert.equal(shortName("n".repeat(32)), "n".repeat(32));
  assert.equal(shortName("n".repeat(33)), `${"n".repeat(31)}…`);
});

test("on iOS and Android, an interface with anything that reads project data brings the warning, and links still ask first", () => {
  const warns = (permission, opens, platform) => approvalWarns([permission], { opens, platform });
  const reads = ["traffic:read", "hooks:read", "scope:read", "logbook:write", "launchpad:write", "future:read"];
  assert.deepEqual(["ios", "android"].flatMap((phone) => reads.map((p) => warns(p, true, phone))), [...reads, ...reads].map(() => true));
  assert.deepEqual(["ui:navigate", "traffic:write", "scope:write"].map((p) => warns(p, true, "android")), [false, false, false]);
  assert.deepEqual([warns("traffic:read", false, "android"), warns("traffic:read", true, "desktop")], [false, false]);
  assert.equal(warns("network", false, "desktop"), true);
  assert.equal(exfiltrates(reads), false);
});

test("network and hooks:write can send project data out, and an unknown permission reads as its key", () => {
  assert.deepEqual(["network", "hooks:write", "traffic:read"].map((p) => exfiltrates([p])), [true, true, false]);
  assert.equal(permissionText("future:thing"), "future:thing");
});

test("permissions the replaced version didn't have come first, as new", () => {
  const rows = (replaced) => permissionRows(["traffic:read", "network", "hooks:read"], replaced).map((r) => [r.permission, r.added]);
  assert.deepEqual(rows(["traffic:read"]), [["network", true], ["hooks:read", true], ["traffic:read", false]]);
  // It had none, so all are new; with no approved version replaced, none is.
  assert.deepEqual(rows([]).map(([, added]) => added), [true, true, true]);
  assert.deepEqual(rows(null), [["traffic:read", false], ["network", false], ["hooks:read", false]]);
});

test("a refusal is one short phrase, and a call the app has moved on from says nothing", () => {
  const coded = (code, message) => Object.assign(new Error(`POST /x: ${code}`), { code, body: { error: code, message } });
  assert.deepEqual(refusal("Not turned on", coded("extension_changed", "long")), { kind: "warning", text: "Extension changed" });
  assert.deepEqual(refusal("Not turned on", coded("project_changed", "long")), { kind: "warning", text: "Project changed" });
  assert.deepEqual(refusal("Not turned on", coded("not_found")), { kind: "warning", text: "Extension is gone" });
  assert.deepEqual(refusal("Not turned on", coded("lua_error", "hooks.lua:3: oops")), { kind: "error", text: "Not turned on: hooks.lua:3: oops" });
  assert.deepEqual(refusal("Not turned on", coded("internal_server_error")), { kind: "error", text: "Not turned on" });
  const junk = coded("invalid_extension_archive", "invalid extension archive: reading zip archive: zip: not a valid zip file");
  assert.deepEqual(refusal("Not installed", junk), { kind: "error", text: "Not an extension package" });
  assert.equal(refusal("Not turned on", superseded("POST /x")), null);
});
