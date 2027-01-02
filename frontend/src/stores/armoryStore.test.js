import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createArmoryApi } from "./armoryApi.js";
import { createArmoryStore, drawerShareOf } from "./createArmoryStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

// The drawer's share of the workspace, for a page whose workspace is 800 px
// tall and whose traffic section is `traffic` px (0 while it is measuring).
function share(split, { trafficOpen = true, traffic = 240 } = {}) {
  return drawerShareOf(split, { trafficOpen, trafficHeight: traffic, workspaceHeight: 800 });
}

test("until it is dragged, the drawer covers exactly the open traffic section", () => {
  assert.equal(share(null, { traffic: 240 }), 0.3);
  assert.equal(share(null, { traffic: 400 }), 0.5);
});

test("with the traffic section folded, the drawer opens at 38 % of the workspace", () => {
  assert.equal(share(null, { trafficOpen: false, traffic: 30 }), 0.38);
});

test("a dragged share holds whatever the traffic section", () => {
  assert.equal(share(0.7, { traffic: 240 }), 0.7);
  assert.equal(share(0.7, { trafficOpen: false }), 0.7);
});

test("selectTemplate and updateRunSettings store the per-position wordlist settings shape and accept legacy selectedWordlists", () => {
  const store = createArmoryStore(createArmoryApi(fakeServiceClient({})));
  const template = { ID: "t1", Name: "Login", Description: "", RawTemplate: "GET /?a=@@1@@&b=@@2@@ HTTP/1.1", Framing: "" };

  const initial = store.selectTemplate(template);
  assert.deepEqual(initial.settings, {
    attackType: "harpoon",
    useHTTPS: true,
    maxConcurrent: 10,
    sharedWordlist: "",
    perPositionWordlists: {},
    harpoonPerPosition: false,
  });

  store.updateRunSettings("t1", {
    attackType: "harpoon",
    useHTTPS: false,
    maxConcurrent: 6,
    sharedWordlist: "sqli.txt",
    perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" },
    harpoonPerPosition: true,
  });
  assert.deepEqual(get(store).runSettingsByTemplate.t1, {
    attackType: "harpoon",
    useHTTPS: false,
    maxConcurrent: 6,
    sharedWordlist: "sqli.txt",
    perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" },
    harpoonPerPosition: true,
  });

  // Backwards-compatible handling if legacy selectedWordlists is ever passed.
  store.updateRunSettings("t1", {
    attackType: "broadside",
    useHTTPS: true,
    maxConcurrent: 4,
    selectedWordlists: ["words.txt"],
  });
  assert.deepEqual(get(store).runSettingsByTemplate.t1, {
    attackType: "broadside",
    useHTTPS: true,
    maxConcurrent: 4,
    sharedWordlist: "words.txt",
    perPositionWordlists: { 0: "words.txt" },
    harpoonPerPosition: false,
  });
});

test("validateRun and launchRun send per-position harpoon wordlists on the wire", async () => {
  const createdRun = {
    id: "r-multi",
    template_id: "t1",
    template_snapshot: "GET /?a=@@1@@&b=@@2@@ HTTP/1.1",
    use_https: true,
    wordlists: ["ids.txt", "roles.txt"],
    status: "draft",
    attack_type: "harpoon",
    max_concurrent: 5,
    created_at: "2027-01-02T00:00:00Z",
  };
  const client = fakeServiceClient({
    "POST /armory/run/validate": { status: "ok", scope: null },
    "POST /armory/run": createdRun,
    "POST /armory/run/r-multi/start": { ...createdRun, status: "in_progress" },
    "GET /armory/run/r-multi": { ...createdRun, status: "in_progress" },
  });
  const store = createArmoryStore(createArmoryApi(client));

  await store.validateRun({
    rawTemplate: "GET /?a=@@1@@&b=@@2@@ HTTP/1.1",
    attackType: "harpoon",
    useHTTPS: true,
    wordlists: ["ids.txt", "roles.txt"],
    maxConcurrent: 5,
  });
  assert.deepEqual(client.calls.at(-1).body.wordlists, ["ids.txt", "roles.txt"]);

  await store.launchRun(
    {
      templateId: "t1",
      rawTemplate: "GET /?a=@@1@@&b=@@2@@ HTTP/1.1",
      attackType: "harpoon",
      useHTTPS: true,
      wordlists: ["ids.txt", "roles.txt"],
      maxConcurrent: 5,
    },
    { start: true },
  );
  const createCall = client.calls.find(({ method, path }) => method === "POST" && path === "/armory/run");
  assert.deepEqual(createCall.body.wordlists, ["ids.txt", "roles.txt"]);
  assert.equal(createCall.body.attack_type, "harpoon");
});
