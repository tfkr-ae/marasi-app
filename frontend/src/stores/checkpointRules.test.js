// Checkpoint's interception rules, kept in the editor's stores, over a fake
// client that answers the /checkpoint/script routes as Marasi does.
import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { isSuperseded, serviceError } from "../lib/service/errors.js";
import { createCheckpointRules, createCheckpointRulesApi, toRules } from "./checkpointRules.js";

const READY = { status: "ready", error: "" };
const UNTRUSTED = { status: "untrusted_script", error: "" };
const digestOf = (lua) => createHash("sha256").update(lua).digest("hex");

function setup(lua = "-- held", status = "ready") {
  const makeScript = (content, scriptStatus = "ready", scriptError = "") => ({
    lua_content: content,
    digest: digestOf(content),
    script_status: scriptStatus,
    ...(scriptError ? { script_error: scriptError } : {}),
  });
  const service = {
    script: makeScript(lua, status),
    live: true,
    calls: [],
    setScript(content, scriptStatus = "untrusted_script", scriptError = "") {
      service.script = makeScript(content, scriptStatus, scriptError);
    },
  };
  const broken = () => service.script.lua_content.includes("boom");
  const client = {
    bind: () => ({ live: () => service.live }),
    get: async (path) => {
      service.calls.push({ method: "GET", path });
      return { ...service.script };
    },
    put: async (path, body) => {
      service.calls.push({ method: "PUT", path, body });
      if (body.lua_content.includes("boom")) {
        throw serviceError({ method: "PUT", path, status: 400, body: { error: "lua_error", message: "boom" } });
      }
      service.script = makeScript(body.lua_content, "ready");
      return { ...service.script };
    },
    post: async (path, body) => {
      service.calls.push({ method: "POST", path, body });
      if (!/^[0-9a-f]{64}$/.test(body?.digest ?? "")) {
        throw serviceError({ method: "POST", path, status: 400, body: { error: "invalid_checkpoint_request", message: "digest must be a 64-character lowercase hex SHA-256 digest" } });
      }
      if (body.digest !== service.script.digest) {
        throw serviceError({ method: "POST", path, status: 409, body: { error: "checkpoint_script_changed", message: "the Checkpoint script is not the one that was reviewed" } });
      }
      service.script = broken()
        ? makeScript(service.script.lua_content, "script_error", "boom")
        : makeScript(service.script.lua_content, "ready");
      return { ...service.script };
    },
  };
  const code = writable("");
  const applied = writable("");
  const state = writable(READY);
  const digest = writable("");
  const rules = createCheckpointRules(createCheckpointRulesApi(client), { code, applied, state, digest });
  return { service, rules, code, applied, state, digest };
}

test("load reads the rules into the editor, with whether they run", async () => {
  const { rules, code, applied, state, digest } = setup("return true", "untrusted_script");
  await rules.load();
  assert.deepEqual([get(code), get(applied), get(state), get(digest)], ["return true", "return true", UNTRUSTED, digestOf("return true")]);
});

test("apply stores the rules, which approves them", async () => {
  const { service, rules, code, applied, state, digest } = setup("-- held", "untrusted_script");
  await rules.load();
  code.set("-- new");
  await rules.apply("-- new");
  assert.equal(service.script.lua_content, "-- new");
  assert.deepEqual([get(applied), get(state), get(digest)], ["-- new", READY, digestOf("-- new")]);
});

test("rules that don't load are refused with the Lua error and stay unapplied", async () => {
  const { rules, code, applied } = setup();
  await rules.load();
  code.set("boom");
  await assert.rejects(rules.apply("boom"), (err) => err.code === "lua_error" && err.body.message === "boom");
  assert.deepEqual([get(code), get(applied)], ["boom", "-- held"]);
});

test("resync takes the service's rules, keeping an edit not yet applied", async () => {
  const { service, rules, code, applied } = setup("-- one");
  await rules.load();
  service.setScript("-- two", "ready");
  await rules.resync();
  assert.deepEqual([get(code), get(applied)], ["-- two", "-- two"]);

  code.set("-- my edit");
  service.setScript("-- three", "ready");
  await rules.resync();
  assert.deepEqual([get(code), get(applied)], ["-- my edit", "-- three"]);
});

test("approve sends the reviewed digest and runs the rules shown, keeping an edit", async () => {
  const { service, rules, code, applied, state } = setup("-- shared", "untrusted_script");
  await rules.load();
  code.set("-- my edit");
  assert.equal(await rules.approve(), true);
  assert.deepEqual([get(code), get(applied), get(state)], ["-- my edit", "-- shared", READY]);
  const approveCall = service.calls.find((c) => c.method === "POST" && c.path === "/checkpoint/script/approve");
  assert.deepEqual(approveCall?.body, { digest: digestOf("-- shared") });
});

test("approve refuses on 409 checkpoint_script_changed, shows the new rules, and approves them on retry", async () => {
  const { service, rules, code, applied, state } = setup("-- shared", "untrusted_script");
  await rules.load();
  service.setScript("-- swapped", "untrusted_script");

  assert.equal(await rules.approve(), false);
  assert.equal(service.script.script_status, "untrusted_script");
  assert.deepEqual([get(code), get(applied), get(state)], ["-- swapped", "-- swapped", UNTRUSTED]);
  const approveCalls = () => service.calls.filter((c) => c.method === "POST" && c.path === "/checkpoint/script/approve");
  assert.deepEqual(approveCalls().map((c) => c.body), [{ digest: digestOf("-- shared") }]);

  assert.equal(await rules.approve(), true);
  assert.equal(service.script.script_status, "ready");
  assert.deepEqual([get(code), get(applied), get(state)], ["-- swapped", "-- swapped", READY]);
  assert.deepEqual(approveCalls().map((c) => c.body), [
    { digest: digestOf("-- shared") },
    { digest: digestOf("-- swapped") },
  ]);
});

test("onUpdated applies checkpoint.script.updated while keeping an unapplied edit", async () => {
  const { service, rules, code, applied, state } = setup("-- one", "ready");
  await rules.load();

  // Revocation while clean updates status and lets Approve send the current digest.
  service.setScript("-- one", "untrusted_script");
  rules.onUpdated(toRules({ ...service.script }));
  assert.deepEqual([get(code), get(applied), get(state)], ["-- one", "-- one", UNTRUSTED]);

  // Another client replaces the script while the researcher has an unapplied edit.
  code.set("-- local draft");
  service.setScript("-- from-other-client", "untrusted_script");
  rules.onUpdated(toRules({ ...service.script }));
  assert.deepEqual([get(code), get(applied), get(state)], ["-- local draft", "-- from-other-client", UNTRUSTED]);

  assert.equal(await rules.approve(), true);
  const approveCall = service.calls.find((c) => c.method === "POST" && c.path === "/checkpoint/script/approve");
  assert.deepEqual(approveCall?.body, { digest: digestOf("-- from-other-client") });
  assert.deepEqual([get(code), get(applied), get(state)], ["-- local draft", "-- from-other-client", READY]);
});

test("clear resets the reviewed digest so approve re-reads instead of sending a stale one", async () => {
  const { service, rules, code, applied, state, digest } = setup("-- shared", "untrusted_script");
  await rules.load();
  rules.clear();
  assert.deepEqual([get(code), get(applied), get(state), get(digest)], ["", "", READY, ""]);
  assert.equal(await rules.approve(), false);
  assert.deepEqual([get(code), get(applied), get(state)], ["-- shared", "-- shared", UNTRUSTED]);
  assert.ok(!service.calls.some((c) => c.method === "POST" && c.path === "/checkpoint/script/approve"));
});

test("approving rules that don't load shows why", async () => {
  const { rules, state } = setup("boom", "untrusted_script");
  await rules.load();
  assert.equal(await rules.approve(), true);
  assert.deepEqual(get(state), { status: "script_error", error: "boom" });
});

test("a connection switch stops an approval", async () => {
  const { service, rules, state } = setup("-- shared", "untrusted_script");
  await rules.load();
  service.live = false;
  await assert.rejects(rules.approve(), isSuperseded);
  assert.deepEqual(get(state), UNTRUSTED);
});
