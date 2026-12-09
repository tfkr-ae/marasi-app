// Compass's scope: the rules, the default policy and the switch, read from
// the service through createScopeApi (over a fake service client) and kept
// by createScopeStore.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createScopeApi } from "./scopeApi.js";
import { createScopeStore } from "./createScopeStore.js";

const PROBE = "0190-probe";

const ruleBody = (fields) => ({ scheme: "", host: "", port: "", path: "", enabled: true, note: "", owner: "project", ...fields });

const scopeBody = () => ({
  enabled: true,
  default: "out",
  rules: [
    ruleBody({ id: 1, action: "include", host: "(.*\\.)?acme\\.test", note: "the target" }),
    ruleBody({ id: 2, action: "exclude", host: "(.*\\.)?acme\\.test", path: "/logout" }),
    ruleBody({ id: 3, action: "include", host: "api\\.acme\\.test", enabled: false }),
    ruleBody({ id: 4, action: "exclude", host: ".*\\.gstatic\\.com", owner: "global", owner_id: "6f1c-built", builtin: true, orphaned: false }),
    ruleBody({ id: 5, action: "include", host: "partner\\.test", owner: "global", owner_id: "77aa-mine", builtin: false, orphaned: false }),
    ruleBody({ id: 6, action: "exclude", host: "old\\.test", owner: "global", owner_id: "9d0e-gone", builtin: false, orphaned: true }),
    ruleBody({ id: 7, action: "exclude", host: "tracker\\.test", owner: "extension", owner_id: PROBE }),
  ],
});

function setup(routes = { "GET /scope": scopeBody() }, extensions = writable([{ ID: PROBE, Name: "probe" }])) {
  const client = fakeServiceClient(routes);
  const store = createScopeStore(createScopeApi(client), { extensions });
  return { client, store, extensions };
}

const section = (store, key) => get(store).sections.find((s) => s.key === key);
const ids = (store, key) => section(store, key).rules.map((r) => r.id);

test("load shows the default policy, the switch and every rule under Exclude, Include and Global", async () => {
  const { store } = setup();
  await store.load();
  const state = get(store);
  assert.equal(state.loaded, true);
  assert.equal(state.enabled, true);
  assert.equal(state.defaultPolicy, "out");
  assert.deepEqual(state.sections.map((s) => [s.key, s.title]), [["exclude", "Exclude"], ["include", "Include"], ["global", "Global"]]);
  assert.deepEqual(ids(store, "exclude"), [2, 7]);
  assert.deepEqual(ids(store, "include"), [1, 3]);
  assert.deepEqual(ids(store, "global"), [4, 6, 5]);
});

test("a rule reads as its pattern, with its raw regex, note, action and whether it is on", async () => {
  const { store } = setup();
  await store.load();
  const [target, disabled] = section(store, "include").rules;
  assert.equal(target.pattern.text, "*.acme.test");
  assert.equal(target.pattern.raw, "Host (.*\\.)?acme\\.test");
  assert.equal(target.note, "the target");
  assert.equal(target.action, "include");
  assert.equal(target.enabled, true);
  assert.equal(disabled.enabled, false);
  assert.equal(section(store, "exclude").rules[0].pattern.path, "/logout");
});

test("each rule names its owner: Project, Built-in, Global, Orphaned or the extension's name", async () => {
  const { store } = setup();
  await store.load();
  const owners = Object.fromEntries(get(store).sections.flatMap((s) => s.rules).map((r) => [r.id, [r.ownerLabel, r.orphaned]]));
  assert.deepEqual(owners, {
    1: ["Project", false],
    2: ["Project", false],
    3: ["Project", false],
    4: ["Built-in", false],
    5: ["Global", false],
    6: ["Orphaned", true],
    7: ["probe", false],
  });
});

test("an extension's rule takes its name once the extensions are read", async () => {
  const extensions = writable([]);
  const { store } = setup(undefined, extensions);
  await store.load();
  assert.equal(section(store, "exclude").rules[1].ownerLabel, "Extension");
  extensions.set([{ ID: PROBE, Name: "probe" }]);
  assert.equal(section(store, "exclude").rules[1].ownerLabel, "probe");
});

test("rules within a section are sorted by their readable pattern", async () => {
  const { store } = setup({
    "GET /scope": {
      enabled: true,
      default: "in",
      rules: [
        ruleBody({ id: 1, action: "include", host: "zeta\\.test" }),
        ruleBody({ id: 2, action: "include", host: "(.*\\.)?beta\\.test" }),
        ruleBody({ id: 3, action: "include", host: "alpha\\.test" }),
      ],
    },
  });
  await store.load();
  assert.deepEqual(section(store, "include").rules.map((r) => r.pattern.text), ["*.beta.test", "alpha.test", "zeta.test"]);
});

const shownIds = (store) => get(store).sections.flatMap((s) => s.rules.map((r) => r.id));

test("the filter keeps the rules whose pattern, note or owner holds its text, in any case", async () => {
  const { store } = setup();
  await store.load();
  store.setFilter("LOGOUT");
  assert.deepEqual(shownIds(store), [2]);
  store.setFilter("target");
  assert.deepEqual(shownIds(store), [1]);
  store.setFilter("built-in");
  assert.deepEqual(shownIds(store), [4]);
  store.setFilter("probe");
  assert.deepEqual(shownIds(store), [7]);
  store.setFilter("");
  assert.equal(shownIds(store).length, 7);
});

test("scope.updated replaces the scope from its body, without reading it", async () => {
  const { store, client } = setup();
  await store.load();
  const reads = client.calls.length;
  store.onUpdated({
    enabled: false,
    default: "in",
    rules: [ruleBody({ id: 9, action: "exclude", host: "new\\.test", note: "added by the CLI" })],
  });
  const state = get(store);
  assert.equal(client.calls.length, reads);
  assert.equal(state.enabled, false);
  assert.equal(state.defaultPolicy, "in");
  assert.deepEqual(state.sections.map((s) => s.rules.map((r) => r.id)), [[9], [], []]);
});

test("resync reads the scope again and keeps the filter", async () => {
  const routes = { "GET /scope": scopeBody() };
  const { store } = setup(routes);
  await store.load();
  store.setFilter("acme");
  routes["GET /scope"] = {
    enabled: true,
    default: "in",
    rules: [ruleBody({ id: 1, action: "include", host: "(.*\\.)?acme\\.test" }), ruleBody({ id: 8, action: "include", host: "beta\\.acme\\.test" })],
  };
  await store.resync();
  const state = get(store);
  assert.equal(state.filter, "acme");
  assert.equal(state.defaultPolicy, "in");
  assert.deepEqual(shownIds(store), [1, 8]);
});

test("clear forgets the last project's scope and the filter, and drops a read it superseded", async () => {
  let answer;
  const { store } = setup({ "GET /scope": () => new Promise((resolve) => (answer = resolve)) });
  store.setFilter("acme");
  const reading = store.load();
  store.clear();
  answer(scopeBody());
  await reading;
  const state = get(store);
  assert.equal(state.loaded, false);
  assert.equal(state.filter, "");
  assert.deepEqual(shownIds(store), []);
});

const rule = (store, id) => get(store).sections.flatMap((s) => s.rules).find((r) => r.id === id);

test("the Scope switch asks the service and shows the scope it answers", async () => {
  const routes = { "GET /scope": scopeBody(), "POST /scope/enabled": (_, body) => ({ ...scopeBody(), enabled: body.enabled }) };
  const { store, client } = setup(routes);
  await store.load();
  await store.setEnabled(false);
  assert.deepEqual(client.calls.at(-1), { method: "POST", path: "/scope/enabled", query: undefined, body: { enabled: false } });
  assert.equal(get(store).enabled, false);
});

test("the Default policy asks the service for in or out and shows the policy it answers", async () => {
  const routes = { "GET /scope": scopeBody(), "POST /scope/default": (_, body) => ({ ...scopeBody(), default: body.default }) };
  const { store, client } = setup(routes);
  await store.load();
  await store.setDefaultPolicy("in");
  assert.deepEqual(client.calls.at(-1), { method: "POST", path: "/scope/default", query: undefined, body: { default: "in" } });
  assert.equal(get(store).defaultPolicy, "in");
});

for (const [owner, id] of [["project", 1], ["global copy", 5], ["orphaned copy", 6], ["extension", 7]]) {
  test(`turning a ${owner} rule off sends only enabled to its rule route and shows the rule it answers`, async () => {
    const routes = {
      "GET /scope": scopeBody(),
      [`POST /scope/rules/${id}`]: (_, body) => ({ ...scopeBody().rules.find((r) => r.id === id), enabled: body.enabled }),
    };
    const { store, client } = setup(routes);
    await store.load();
    await store.setRuleEnabled(id, false);
    assert.deepEqual(client.calls.at(-1), { method: "POST", path: `/scope/rules/${id}`, query: undefined, body: { enabled: false } });
    assert.equal(rule(store, id).enabled, false);
    assert.equal(rule(store, 3).enabled, false);
    assert.equal(rule(store, 2).enabled, true);
  });
}

test("the switch, the default policy and each owner's toggle made elsewhere show from scope.updated", async () => {
  const { store } = setup();
  await store.load();
  const body = scopeBody();
  body.enabled = false;
  body.default = "in";
  for (const r of body.rules) if ([1, 5, 6, 7].includes(r.id)) r.enabled = false;
  store.onUpdated(body);
  const state = get(store);
  assert.equal(state.enabled, false);
  assert.equal(state.defaultPolicy, "in");
  assert.deepEqual([1, 2, 5, 6, 7].map((id) => rule(store, id).enabled), [false, true, false, false, false]);
});

test("a refused write throws and leaves the scope as the service last gave it", async () => {
  const refused = { status: 403, body: { error: "scope_rule_owner_forbids", message: "the project may only change enabled" } };
  const { store } = setup({ "GET /scope": scopeBody(), "POST /scope/enabled": refused, "POST /scope/default": refused, "POST /scope/rules/7": refused });
  await store.load();
  await assert.rejects(store.setEnabled(false), { code: "scope_rule_owner_forbids" });
  await assert.rejects(store.setDefaultPolicy("in"), { code: "scope_rule_owner_forbids" });
  await assert.rejects(store.setRuleEnabled(7, false), { code: "scope_rule_owner_forbids" });
  const state = get(store);
  assert.equal(state.enabled, true);
  assert.equal(state.defaultPolicy, "out");
  assert.equal(rule(store, 7).enabled, true);
});

test("a toggle answered after a scope.updated removed the rule doesn't bring it back", async () => {
  let answer;
  const { store } = setup({ "GET /scope": scopeBody(), "POST /scope/rules/1": () => new Promise((resolve) => (answer = resolve)) });
  await store.load();
  const toggling = store.setRuleEnabled(1, false);
  store.onUpdated({ ...scopeBody(), rules: scopeBody().rules.filter((r) => r.id !== 1) });
  answer({ ...scopeBody().rules[0], enabled: false });
  await toggling;
  assert.equal(rule(store, 1), undefined);
});
