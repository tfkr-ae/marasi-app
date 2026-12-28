// Checkpoint's interception rules, kept in the editor's stores, over a fake
// client that answers the /checkpoint/script routes as Marasi does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { isSuperseded, serviceError } from "../lib/service/errors.js";
import { createCheckpointRules, createCheckpointRulesApi } from "./checkpointRules.js";

const READY = { status: "ready", error: "" };
const UNTRUSTED = { status: "untrusted_script", error: "" };

function setup(lua = "-- held", status = "ready") {
  const script = { lua_content: lua, script_status: status };
  const service = { script, live: true, calls: [] };
  const broken = () => service.script.lua_content.includes("boom");
  const client = {
    bind: () => ({ live: () => service.live }),
    get: async (path) => {
      service.calls.push(`GET ${path}`);
      return { ...service.script };
    },
    put: async (path, body) => {
      service.calls.push(`PUT ${path}`);
      if (body.lua_content.includes("boom")) {
        throw serviceError({ method: "PUT", path, status: 400, body: { error: "lua_error", message: "boom" } });
      }
      service.script = { lua_content: body.lua_content, script_status: "ready" };
      return { ...service.script };
    },
    post: async (path) => {
      service.calls.push(`POST ${path}`);
      Object.assign(service.script, broken() ? { script_status: "script_error", script_error: "boom" } : { script_status: "ready" });
      return { ...service.script };
    },
  };
  const code = writable("");
  const applied = writable("");
  const state = writable(READY);
  const rules = createCheckpointRules(createCheckpointRulesApi(client), { code, applied, state });
  return { service, rules, code, applied, state };
}

test("load reads the rules into the editor, with whether they run", async () => {
  const { rules, code, applied, state } = setup("return true", "untrusted_script");
  await rules.load();
  assert.deepEqual([get(code), get(applied), get(state)], ["return true", "return true", UNTRUSTED]);
});

test("apply stores the rules, which approves them", async () => {
  const { service, rules, code, applied, state } = setup("-- held", "untrusted_script");
  await rules.load();
  code.set("-- new");
  await rules.apply("-- new");
  assert.equal(service.script.lua_content, "-- new");
  assert.deepEqual([get(applied), get(state)], ["-- new", READY]);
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
  service.script.lua_content = "-- two";
  await rules.resync();
  assert.deepEqual([get(code), get(applied)], ["-- two", "-- two"]);

  code.set("-- my edit");
  service.script.lua_content = "-- three";
  await rules.resync();
  assert.deepEqual([get(code), get(applied)], ["-- my edit", "-- three"]);
});

test("approve runs the rules shown, keeping an edit", async () => {
  const { rules, code, applied, state } = setup("-- shared", "untrusted_script");
  await rules.load();
  code.set("-- my edit");
  assert.equal(await rules.approve(), true);
  assert.deepEqual([get(code), get(applied), get(state)], ["-- my edit", "-- shared", READY]);
});

test("approve shows rules that changed since, instead of approving them", async () => {
  const { service, rules, code, state } = setup("-- shared", "untrusted_script");
  await rules.load();
  service.script.lua_content = "-- swapped";
  assert.equal(await rules.approve(), false);
  assert.deepEqual([get(code), get(state)], ["-- swapped", UNTRUSTED]);
  assert.ok(!service.calls.includes("POST /checkpoint/script/approve"));
});

test("approving rules that don't load shows why", async () => {
  const { rules, state } = setup("boom", "untrusted_script");
  await rules.load();
  await rules.approve();
  assert.deepEqual(get(state), { status: "script_error", error: "boom" });
});

test("a connection switch stops an approval", async () => {
  const { service, rules, state } = setup("-- shared", "untrusted_script");
  await rules.load();
  service.live = false;
  await assert.rejects(rules.approve(), isSuperseded);
  assert.deepEqual(get(state), UNTRUSTED);
});
