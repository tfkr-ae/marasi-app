// Compass's scope: the rules, the default policy and the switch, read from
// the service through createScopeApi (over a fake service client) and kept
// by createScopeStore.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createScopeApi } from "./scopeApi.js";
import { createScopeStore, fieldErrors, reloadsOn, ruleErrorText } from "./createScopeStore.js";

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

test("includesIdle marks the Include rules while unmatched requests are in scope, whatever the filter shows", async () => {
  const { store } = setup();
  await store.load();
  assert.equal(get(store).includesIdle, false);
  store.onUpdated({ ...scopeBody(), default: "in" });
  assert.equal(get(store).includesIdle, true);
  store.setFilter("logout");
  assert.equal(get(store).includesIdle, true);
  // A global include alone isn't in the Include section.
  store.onUpdated({ ...scopeBody(), default: "in", rules: scopeBody().rules.filter((r) => r.owner === "global") });
  assert.equal(get(store).includesIdle, false);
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

// The Test strip. The check waits `testDelay` ms after the last change
// (0 here), so `settle` lets it and its answer land.
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const checkAnswer = (fields) => ({ in_scope: true, tested_url: "https://acme.test/", rule: null, scope_enabled: true, ...fields });

function setupTest(check, scope = scopeBody()) {
  const routes = { "GET /scope": scope, "POST /scope/check": check };
  const client = fakeServiceClient(routes);
  const store = createScopeStore(createScopeApi(client), { testDelay: 0 });
  return { client, store, routes };
}

const checks = (client) => client.calls.filter((c) => c.path === "/scope/check").map((c) => c.body);

test("testing a URL shows the service's verdict and marks the rule that decided", async () => {
  const logout = ruleBody({ id: 2, action: "exclude", host: "(.*\\.)?acme\\.test", path: "/logout" });
  const { client, store } = setupTest(checkAnswer({ in_scope: false, tested_url: "https://acme.test/logout", rule: logout }));
  await store.load();
  store.setTestUrl("https://acme.test/logout");
  assert.equal(get(store).testUrl, "https://acme.test/logout");
  await settle();
  assert.deepEqual(checks(client), [{ url: "https://acme.test/logout" }]);
  const state = get(store);
  assert.deepEqual(state.test, { inScope: false, testedUrl: "https://acme.test/logout", scopeEnabled: true });
  assert.equal(state.decidingId, 2);
});

test("a URL without a scheme goes as https, keeps showing as typed, and the default policy marks no rule", async () => {
  const { client, store } = setupTest(checkAnswer({ in_scope: false, tested_url: "https://elsewhere.test/a", rule: null }));
  await store.load();
  store.setTestUrl("elsewhere.test/a");
  await settle();
  assert.deepEqual(checks(client), [{ url: "https://elsewhere.test/a" }]);
  assert.equal(get(store).testUrl, "elsewhere.test/a");
  const state = get(store);
  assert.deepEqual(state.test, { inScope: false, testedUrl: "https://elsewhere.test/a", scopeEnabled: true });
  assert.equal(state.decidingId, null);
});

test("a host and port without a scheme goes as https, not as a scheme named after the host", async () => {
  const { client, store } = setupTest(checkAnswer({ in_scope: true, tested_url: "https://localhost:3000/api", rule: null }));
  await store.load();
  store.setTestUrl("localhost:3000/api");
  await settle();
  assert.deepEqual(checks(client), [{ url: "https://localhost:3000/api" }]);
});

test("with scope switched off, the test gives the rules' answer and says scope is off", async () => {
  const target = ruleBody({ id: 1, action: "include", host: "(.*\\.)?acme\\.test" });
  const { store } = setupTest(checkAnswer({ in_scope: true, tested_url: "https://acme.test/", rule: target, scope_enabled: false }));
  await store.load();
  store.setTestUrl("https://acme.test/");
  await settle();
  const state = get(store);
  assert.deepEqual(state.test, { inScope: true, testedUrl: "https://acme.test/", scopeEnabled: false });
  assert.equal(state.decidingId, 1);
});

test("a URL the service can't parse shows no verdict and marks no rule", async () => {
  const routes = { "GET /scope": scopeBody(), "POST /scope/check": checkAnswer({ rule: ruleBody({ id: 1, action: "include" }) }) };
  const client = fakeServiceClient(routes);
  const store = createScopeStore(createScopeApi(client), { testDelay: 0 });
  await store.load();
  store.setTestUrl("https://acme.test/");
  await settle();
  assert.equal(get(store).decidingId, 1);
  routes["POST /scope/check"] = { status: 400, body: { error: "bad_request" } };
  store.setTestUrl("https://[::1");
  await settle();
  const state = get(store);
  assert.equal(state.testUrl, "https://[::1");
  assert.equal(state.test, null);
  assert.equal(state.decidingId, null);
});

test("clearing the URL clears the verdict without asking the service", async () => {
  const { client, store } = setupTest(checkAnswer({ rule: ruleBody({ id: 1, action: "include" }) }));
  await store.load();
  store.setTestUrl("https://acme.test/");
  await settle();
  store.setTestUrl("  ");
  assert.equal(get(store).test, null);
  assert.equal(get(store).decidingId, null);
  await settle();
  assert.equal(checks(client).length, 1);
});

test("typing sends one check once typing stops, and an older answer never replaces a newer one", async () => {
  const answers = [];
  const client = fakeServiceClient({
    "GET /scope": scopeBody(),
    "POST /scope/check": (_query, body) => new Promise((resolve) => answers.push({ url: body.url, resolve })),
  });
  const store = createScopeStore(createScopeApi(client), { testDelay: 20 });
  await store.load();
  store.setTestUrl("a");
  store.setTestUrl("ac");
  store.setTestUrl("acme.test");
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(checks(client), [{ url: "https://acme.test" }]);
  store.setTestUrl("acme.test/logout");
  await new Promise((resolve) => setTimeout(resolve, 40));
  answers[1].resolve(checkAnswer({ in_scope: false, tested_url: "https://acme.test/logout" }));
  answers[0].resolve(checkAnswer({ in_scope: true, tested_url: "https://acme.test" }));
  await settle();
  assert.equal(get(store).test.testedUrl, "https://acme.test/logout");
});

test("scope.updated tests the URL again, so the verdict follows a rule that changed", async () => {
  const routes = { "GET /scope": scopeBody(), "POST /scope/check": checkAnswer({ in_scope: true, tested_url: "https://acme.test/", rule: ruleBody({ id: 1, action: "include" }) }) };
  const client = fakeServiceClient(routes);
  const store = createScopeStore(createScopeApi(client), { testDelay: 0 });
  await store.load();
  store.setTestUrl("acme.test");
  await settle();
  routes["POST /scope/check"] = checkAnswer({ in_scope: false, tested_url: "https://acme.test/", rule: ruleBody({ id: 9, action: "exclude" }) });
  store.onUpdated({ enabled: true, default: "out", rules: [ruleBody({ id: 9, action: "exclude", host: "acme\\.test" })] });
  await settle();
  assert.equal(checks(client).length, 2);
  assert.equal(get(store).test.inScope, false);
  assert.equal(get(store).decidingId, 9);
});

test("scope.updated with no URL in the strip sends no check", async () => {
  const { client, store } = setupTest(checkAnswer({}));
  await store.load();
  store.onUpdated(scopeBody());
  await settle();
  assert.equal(checks(client).length, 0);
});

test("resync keeps the test URL and tests it again; clear forgets it", async () => {
  const { client, store } = setupTest(checkAnswer({ rule: ruleBody({ id: 1, action: "include" }) }));
  await store.load();
  store.setTestUrl("acme.test");
  await settle();
  await store.resync();
  await settle();
  assert.equal(get(store).testUrl, "acme.test");
  assert.equal(checks(client).length, 2);
  store.clear();
  const state = get(store);
  assert.equal(state.testUrl, "");
  assert.equal(state.test, null);
  assert.equal(state.decidingId, null);
});

// The rule modal: what each owner allows, saving, deleting and the dry-run check.

test("each owner allows its own edits: a project rule all, a global copy an edit, an orphaned copy a delete, an extension's rule neither", async () => {
  const { store } = setup();
  await store.load();
  const allows = (id) => {
    const { edit, remove, locked } = rule(store, id).access;
    return [edit, remove, locked];
  };
  assert.deepEqual(allows(1), [true, true, ""]);
  assert.deepEqual(allows(5), [true, false, ""]);
  assert.deepEqual(allows(4), [true, false, ""]);
  assert.match(rule(store, 5).access.note, /other projects .* next open/i);
  assert.equal(allows(6)[0], false);
  assert.equal(allows(6)[1], true);
  assert.match(allows(6)[2], /this machine/);
  assert.deepEqual(allows(7).slice(0, 2), [false, false]);
  assert.equal(allows(7)[2], "From the probe extension: on/off only.");
});

const draft = (fields) => ({ action: "include", scheme: "", host: "", port: "", path: "", note: "", ...fields });
const writes = (client) => client.calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path, c.body]);

test("a new rule is added to the project with its action, patterns and note, and shows at once", async () => {
  const added = ruleBody({ id: 20, action: "exclude", host: "cdn\\.acme\\.test", note: "noise" });
  const { client, store } = setup({ "GET /scope": scopeBody(), "POST /scope/rules": added });
  await store.load();
  await store.saveRule(null, draft({ action: "exclude", host: "cdn\\.acme\\.test", note: "noise" }));
  assert.deepEqual(writes(client), [["POST", "/scope/rules", { action: "exclude", scheme: "", host: "cdn\\.acme\\.test", port: "", path: "", note: "noise" }]]);
  assert.equal(rule(store, 20).ownerLabel, "Project");
  assert.deepEqual(ids(store, "exclude"), [2, 20, 7]);
});

test("editing a project rule sends its patterns, note and action to the rule, never its on/off", async () => {
  const { client, store } = setup({ "GET /scope": scopeBody(), "POST /scope/rules/1": ruleBody({ id: 1, action: "exclude", host: "acme\\.test" }) });
  await store.load();
  await store.saveRule(rule(store, 1), draft({ action: "exclude", host: "acme\\.test", note: "" }));
  assert.deepEqual(writes(client), [["POST", "/scope/rules/1", { action: "exclude", scheme: "", host: "acme\\.test", port: "", path: "", note: "" }]]);
  assert.equal(rule(store, 1).action, "exclude");
});

test("editing a global copy changes this machine's global rule, not the copy", async () => {
  const global = { id: "77aa-mine", action: "exclude", scheme: "", host: "partner\\.test", port: "", path: "", enabled: true, note: "", builtin: false };
  const { client, store } = setup({ "GET /scope": scopeBody(), "POST /scope/globals/77aa-mine": global });
  await store.load();
  await store.saveRule(rule(store, 5), draft({ action: "exclude", host: "partner\\.test" }));
  assert.deepEqual(writes(client), [["POST", "/scope/globals/77aa-mine", { action: "exclude", scheme: "", host: "partner\\.test", port: "", path: "", note: "" }]]);
});

test("an orphaned copy or an extension's rule is never saved", async () => {
  const { client, store } = setup();
  await store.load();
  await assert.rejects(store.saveRule(rule(store, 6), draft({ host: "x" })));
  await assert.rejects(store.saveRule(rule(store, 7), draft({ host: "x" })));
  assert.deepEqual(writes(client), []);
});

test("deleting a project rule or an orphaned copy removes it from the project at once", async () => {
  const { client, store } = setup({
    "GET /scope": scopeBody(),
    "DELETE /scope/rules/2": scopeBody().rules[1],
    "DELETE /scope/rules/6": scopeBody().rules[5],
  });
  await store.load();
  await store.deleteRule(rule(store, 2));
  await store.deleteRule(rule(store, 6));
  assert.deepEqual(writes(client), [["DELETE", "/scope/rules/2", undefined], ["DELETE", "/scope/rules/6", undefined]]);
  assert.equal(rule(store, 2), undefined);
  assert.equal(rule(store, 6), undefined);
});

test("a global copy or an extension's rule is never deleted from Compass", async () => {
  const { client, store } = setup();
  await store.load();
  await assert.rejects(store.deleteRule(rule(store, 5)));
  await assert.rejects(store.deleteRule(rule(store, 7)));
  assert.deepEqual(writes(client), []);
});

test("the dry-run check sends the draft's action and patterns with the From URL, https when it names no scheme, and answers the match", async () => {
  const { client, store } = setup({
    "GET /scope": scopeBody(),
    "POST /scope/rules/check": { valid: true, patterns: [], tested_url: "https://api.acme.test/v1", matches: true },
  });
  const answer = await store.checkRule({ ...draft({ host: "api\\.acme\\.test", note: "kept out" }), enabled: true }, "api.acme.test/v1");
  assert.deepEqual(writes(client), [["POST", "/scope/rules/check", { action: "include", scheme: "", host: "api\\.acme\\.test", port: "", path: "", url: "https://api.acme.test/v1" }]]);
  assert.deepEqual(answer, { valid: true, errors: {}, testedUrl: "https://api.acme.test/v1", matches: true });
});

test("the dry-run check names each refused pattern's part, message and byte position; a URL that doesn't parse gives no match", async () => {
  const { store } = setup({
    "POST /scope/rules/check": {
      valid: false,
      patterns: [
        { part: "host", message: "error parsing regexp: missing closing ): `(acme`", position: 0 },
        { part: "path", message: "error parsing regexp: missing argument to repetition operator: `*`", position: 0 },
      ],
    },
  });
  const answer = await store.checkRule(draft({ host: "(acme", path: "*" }), "https://[::1");
  assert.equal(answer.valid, false);
  assert.equal(answer.matches, null);
  assert.deepEqual(answer.errors, {
    host: { message: "error parsing regexp: missing closing ): `(acme`", position: 0 },
    path: { message: "error parsing regexp: missing argument to repetition operator: `*`", position: 0 },
  });
});

test("a save the service refuses as an invalid rule names the patterns' errors by field", async () => {
  const refused = { status: 400, body: { error: "invalid_scope_rule", message: "invalid scope rule: port pattern: …", patterns: [{ part: "port", message: "missing closing ]: `[0-9`", position: 0 }] } };
  const { store } = setup({ "GET /scope": scopeBody(), "POST /scope/rules": refused });
  await store.load();
  await assert.rejects(store.saveRule(null, draft({ port: "[0-9" })), (err) => {
    assert.deepEqual(fieldErrors(err), { port: { message: "missing closing ]: `[0-9`", position: 0 } });
    return true;
  });
});

test("a save or delete refused because the rule is gone or its owner forbids it reads the scope again", async () => {
  let reads = 0;
  const { store } = setup({
    "GET /scope": () => (reads++, scopeBody()),
    "POST /scope/rules/1": { status: 404, body: { error: "scope_rule_not_found" } },
    "POST /scope/globals/77aa-mine": { status: 404, body: { error: "global_scope_rule_not_found" } },
    "DELETE /scope/rules/2": { status: 403, body: { error: "scope_rule_owner_forbids", message: "no" } },
  });
  await store.load();
  await assert.rejects(store.saveRule(rule(store, 1), draft({ host: "a" })), { code: "scope_rule_not_found" });
  await assert.rejects(store.saveRule(rule(store, 5), draft({ host: "a" })), { code: "global_scope_rule_not_found" });
  await assert.rejects(store.deleteRule(rule(store, 2)), { code: "scope_rule_owner_forbids" });
  assert.equal(reads, 4);
  assert.equal(fieldErrors(new Error("x")), null);
});

test("the dry-run check sends a blank From URL as blank", async () => {
  const { client, store } = setup({ "POST /scope/rules/check": { valid: true, patterns: [] } });
  await store.checkRule(draft({ host: "a" }), "");
  assert.equal(client.calls[0].body.url, "");
});

test("a toggle refused because the rule is gone reads the scope again", async () => {
  let reads = 0;
  const { store } = setup({
    "GET /scope": () => (reads++, scopeBody()),
    "POST /scope/rules/3": { status: 404, body: { error: "scope_rule_not_found" } },
    "POST /scope/rules/5": { status: 404, body: { error: "global_scope_rule_not_found" } },
  });
  await store.load();
  await assert.rejects(store.setRuleEnabled(3, true), { code: "scope_rule_not_found" });
  await assert.rejects(store.setRuleEnabled(5, false), { code: "global_scope_rule_not_found" });
  assert.equal(reads, 3);
});

test("a refused rule write reads as the refusal, without the route or code", async () => {
  const { store } = setup({
    "GET /scope": scopeBody(),
    "POST /scope/rules/1": { status: 404, body: { error: "scope_rule_not_found" } },
    "DELETE /scope/rules/2": { status: 403, body: { error: "scope_rule_owner_forbids", message: "no" } },
    "POST /scope/rules": { status: 409, body: { error: "conflict", message: "rule already exists" } },
  });
  await store.load();
  const text = (call) => call.then(() => "", ruleErrorText);
  assert.equal(await text(store.saveRule(rule(store, 1), draft({ host: "a" }))), "the rule is gone");
  assert.equal(await text(store.deleteRule(rule(store, 2))), "its owner doesn't allow it");
  assert.equal(await text(store.saveRule(null, draft({ host: "a" }))), "rule already exists");
  assert.equal(await text(store.saveRule(rule(store, 7), draft({ host: "a" }))), "This rule can't be edited here");
  assert.equal(ruleErrorText({ code: "http_error", status: 500, name: "ServiceError" }), "");
});

test("reloadsOn names the refusals that read the scope again: a rule gone or an owner that forbids", () => {
  for (const code of ["scope_rule_not_found", "global_scope_rule_not_found", "scope_rule_owner_forbids"]) assert.equal(reloadsOn({ code }), true, code);
  for (const err of [{ code: "invalid_scope_rule" }, { code: "superseded" }, new Error("x"), null]) assert.equal(reloadsOn(err), false);
});

test("check queries POST /scope/check without mutating the Test strip and enriches the deciding rule with ownerLabel and pattern", async () => {
  const routes = {
    "GET /scope": scopeBody(),
    "POST /scope/check": (_q, body) => {
      if (body.url === "https://tracker.test/a") {
        return checkAnswer({
          in_scope: false,
          tested_url: body.url,
          rule: ruleBody({ id: 7, action: "exclude", host: "tracker\\.test", owner: "extension", owner_id: PROBE }),
        });
      }
      if (body.url === "https://cdn.gstatic.com/") {
        return checkAnswer({
          in_scope: false,
          tested_url: body.url,
          rule: ruleBody({
            id: 4,
            action: "exclude",
            host: ".*\\.gstatic\\.com",
            owner: "global",
            owner_id: "6f1c-built",
            builtin: true,
          }),
        });
      }
      return checkAnswer({ in_scope: false, tested_url: body.url, rule: null });
    },
  };
  const { client, store } = setup(routes);
  await store.load();

  // Extension rule + scheme prepended when omitted
  const extResult = await store.check("tracker.test/a");
  assert.deepEqual(client.calls.at(-1), { method: "POST", path: "/scope/check", query: undefined, body: { url: "https://tracker.test/a" } });
  assert.equal(extResult.inScope, false);
  assert.equal(extResult.scopeEnabled, true);
  assert.equal(extResult.rule.ownerLabel, "probe");
  assert.equal(extResult.rule.pattern.text, "tracker.test");

  // Built-in global rule
  const builtinResult = await store.check("https://cdn.gstatic.com/");
  assert.equal(builtinResult.rule.ownerLabel, "Built-in");
  assert.equal(builtinResult.rule.pattern.text, "*.gstatic.com");

  // Unmatched policy (rule: null)
  const unmatched = await store.check("https://other.test/");
  assert.equal(unmatched.inScope, false);
  assert.equal(unmatched.rule, null);

  // Test strip state was never touched
  const state = get(store);
  assert.equal(state.testUrl, "");
  assert.equal(state.test, null);
  assert.equal(state.decidingId, null);
});

test("saveRule returns the created and updated project rule enriched with ownerLabel, pattern, and access", async () => {
  const added = ruleBody({ id: 25, action: "exclude", host: "cdn\\.acme\\.test", path: "/v2/users/[0-9]+(/.*)?" });
  const updated = ruleBody({ id: 1, action: "exclude", host: "acme\\.test" });
  const { store } = setup({
    "GET /scope": scopeBody(),
    "POST /scope/rules": added,
    "POST /scope/rules/1": updated,
  });
  await store.load();

  const created = await store.saveRule(null, draft({ action: "exclude", host: "cdn\\.acme\\.test", path: "/v2/users/[0-9]+(/.*)?" }));
  assert.equal(created.id, 25);
  assert.equal(created.ownerLabel, "Project");
  assert.equal(created.access.remove, true);
  assert.equal(created.pattern.text, "cdn.acme.test/v2/users/[0-9]+/**");

  const edited = await store.saveRule(rule(store, 1), draft({ action: "exclude", host: "acme\\.test" }));
  assert.equal(edited.id, 1);
  assert.equal(edited.action, "exclude");
  assert.equal(edited.access.edit, true);
});

test("putURL sends POST /scope/url with scheme, updates store rules for added/deleted/enabled, and enriches returned rules", async () => {
  const addedRule = ruleBody({ id: 30, action: "include", host: "new\\.acme\\.test" });
  const deletedRule = ruleBody({ id: 2, action: "exclude", host: "(.*\\.)?acme\\.test", path: "/logout" });
  const enabledRule = ruleBody({ id: 3, action: "include", host: "api\\.acme\\.test", enabled: true });
  const blockingRule = ruleBody({
    id: 4,
    action: "exclude",
    host: ".*\\.gstatic\\.com",
    owner: "global",
    owner_id: "6f1c-built",
    builtin: true,
    orphaned: false,
  });

  const routes = {
    "GET /scope": scopeBody(),
    "POST /scope/url": (_q, body) => {
      if (body.url === "https://new.acme.test" && body.status === "in") {
        return {
          tested_url: "https://new.acme.test",
          status: "in",
          in_scope: true,
          deleted: null,
          added: addedRule,
          enabled: null,
          blocked_by: null,
        };
      }
      if (body.url === "https://acme.test/logout" && body.status === "in") {
        return {
          tested_url: "https://acme.test/logout",
          status: "in",
          in_scope: true,
          deleted: deletedRule,
          added: null,
          enabled: null,
          blocked_by: null,
        };
      }
      if (body.url === "https://api.acme.test" && body.status === "in") {
        return {
          tested_url: "https://api.acme.test",
          status: "in",
          in_scope: true,
          deleted: null,
          added: null,
          enabled: enabledRule,
          blocked_by: null,
        };
      }
      if (body.url === "https://cdn.gstatic.com" && body.status === "in") {
        return {
          tested_url: "https://cdn.gstatic.com",
          status: "in",
          in_scope: false,
          deleted: null,
          added: ruleBody({ id: 31, action: "include", host: "cdn\\.gstatic\\.com" }),
          enabled: null,
          blocked_by: blockingRule,
        };
      }
      // No-op
      return {
        tested_url: body.url,
        status: body.status,
        in_scope: true,
        deleted: null,
        added: null,
        enabled: null,
        blocked_by: null,
      };
    },
  };
  const { client, store } = setup(routes);
  await store.load();

  // 1. Added rule (scheme prepended when omitted)
  const addRes = await store.putURL("new.acme.test", "in");
  assert.deepEqual(client.calls.at(-1), { method: "POST", path: "/scope/url", query: undefined, body: { url: "https://new.acme.test", status: "in" } });
  assert.equal(addRes.testedUrl, "https://new.acme.test");
  assert.equal(addRes.status, "in");
  assert.equal(addRes.inScope, true);
  assert.equal(addRes.added.id, 30);
  assert.equal(addRes.added.access.remove, true);
  assert.equal(addRes.deleted, null);
  assert.equal(addRes.enabled, null);
  assert.equal(addRes.blockedBy, null);
  assert.equal(rule(store, 30).host, "new\\.acme\\.test");

  // 2. Deleted opposite rule
  const delRes = await store.putURL("https://acme.test/logout", "in");
  assert.equal(delRes.deleted.id, 2);
  assert.equal(delRes.added, null);
  assert.equal(rule(store, 2), undefined);

  // 3. Re-enabled disabled rule
  const enRes = await store.putURL("https://api.acme.test", "in");
  assert.equal(enRes.enabled.id, 3);
  assert.equal(enRes.enabled.enabled, true);
  assert.equal(rule(store, 3).enabled, true);

  // 4. Blocked by Built-in global rule
  const blockedRes = await store.putURL("https://cdn.gstatic.com", "in");
  assert.equal(blockedRes.inScope, false);
  assert.equal(blockedRes.added.id, 31);
  assert.equal(blockedRes.blockedBy.ownerLabel, "Built-in");
  assert.equal(blockedRes.blockedBy.pattern.text, "*.gstatic.com");
  assert.equal(rule(store, 31).id, 31);

  // 5. No-op leaves rules unchanged
  const beforeCount = get(store).rules.length;
  const noopRes = await store.putURL("https://already.acme.test", "in");
  assert.equal(noopRes.added, null);
  assert.equal(noopRes.deleted, null);
  assert.equal(noopRes.enabled, null);
  assert.equal(noopRes.blockedBy, null);
  assert.equal(get(store).rules.length, beforeCount);
});

test("putURL drops store update when a project switch (clear) supersedes it", async () => {
  let resolvePut;
  const { store } = setup({
    "GET /scope": scopeBody(),
    "POST /scope/url": () => new Promise((resolve) => (resolvePut = resolve)),
  });
  await store.load();
  const pending = store.putURL("https://new.acme.test", "in");
  store.clear();
  resolvePut({
    tested_url: "https://new.acme.test",
    status: "in",
    in_scope: true,
    deleted: null,
    added: ruleBody({ id: 99, action: "include", host: "new\\.acme\\.test" }),
    enabled: null,
    blocked_by: null,
  });
  await pending;
  assert.equal(get(store).loaded, false);
  assert.equal(rule(store, 99), undefined);
});
