import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createWorkshopApi } from "./workshopApi.js";
import { createWorkshopStore, MAX_LIVE_FEED } from "./createWorkshopStore.js";

const PROJECT_TOKEN = "proj-token-1";

const sampleProjectSnippet = (overrides = {}) => ({
  id: "snip-1",
  name: "List Traffic",
  kind: "script",
  code: "return { ok = true }",
  created_at: "2026-12-29T10:00:00Z",
  updated_at: "2026-12-29T10:00:00Z",
  ...overrides,
});

const sampleLibrarySnippet = (overrides = {}) => ({
  id: "lib-1",
  name: "Strip Auth Header",
  kind: "hook",
  code: "function processRequest(req)\n  req:headers():del(\"Authorization\")\nend",
  created_at: "2026-12-29T09:00:00Z",
  updated_at: "2026-12-29T09:00:00Z",
  ...overrides,
});

const sampleRun = (overrides = {}) => ({
  id: "run-1",
  snippet_id: "snip-1",
  snippet_name: "List Traffic",
  scope: "project",
  code_snapshot: "return { ok = true }",
  status: "ok",
  duration_ms: 14,
  result: { ok: true },
  logs: [{ time: "2026-12-29T10:01:00Z", level: "info", source: "print", text: "done" }],
  started_at: "2026-12-29T10:01:00Z",
  ...overrides,
});

const sampleSession = (overrides = {}) => ({
  id: "sess-1",
  snippet_id: "lib-1",
  snippet_name: "Strip Auth Header",
  scope: "library",
  attached_at: "2026-12-29T10:02:00Z",
  detached_at: null,
  hits: 3,
  errors: 0,
  logs: [{ time: "2026-12-29T10:02:01Z", level: "info", source: "print", text: "stripped" }],
  ...overrides,
});

function setup(extraRoutes = {}, options = {}) {
  const routes = {
    "GET /service/status": { project: "/tmp/acme.marasi", project_token: PROJECT_TOKEN },
    "GET /workshop/hook": { status: "detached" },
    "GET /workshop/snippets": { items: [sampleProjectSnippet()] },
    "GET /workshop/library/snippets": { items: [sampleLibrarySnippet()] },
    "GET /workshop/runs": { items: [sampleRun()] },
    "GET /workshop/hook/sessions": { items: [sampleSession({ detached_at: "2026-12-29T10:05:00Z" })] },
    ...extraRoutes,
  };
  const client = fakeServiceClient(routes);
  const api = createWorkshopApi(client);
  const store = createWorkshopStore(api, options);
  return { client, api, store };
}

test("load reads hook status eagerly for the rail dot without loading Bench lists until watched", async () => {
  const session = sampleSession();
  const { client, store } = setup({
    "GET /workshop/hook": {
      status: "attached",
      snippet_id: "lib-1",
      snippet_name: "Strip Auth Header",
      scope: "library",
      code_digest: "abc123",
      hooks: ["request"],
      session,
    },
  });

  await store.load();
  const state = get(store);
  assert.equal(state.hook.status, "attached");
  assert.equal(state.hook.snippetName, "Strip Auth Header");
  assert.deepEqual(state.hook.hooks, ["request"]);
  assert.equal(state.liveFeed.length, 1);
  assert.equal(state.loaded, false);
  assert.deepEqual(
    client.calls.map((c) => `${c.method} ${c.path}`),
    ["GET /service/status", "GET /workshop/hook"],
  );
  assert.equal(client.calls[1].headers["X-Marasi-Project-Token"], PROJECT_TOKEN);

  // Watching loads snippets, library snippets, runs, and hook sessions.
  const stop = store.watch();
  await store.ready();
  const watched = get(store);
  assert.equal(watched.loaded, true);
  assert.equal(watched.projectSnippets.length, 1);
  assert.equal(watched.librarySnippets.length, 1);
  assert.equal(watched.runs.length, 1);
  assert.equal(watched.hookSessions.length, 1);
  assert.equal(watched.selected.id, "snip-1");
  stop();
});

test("snippet CRUD and copy between project and library send exact routes and tokens", async () => {
  let created = 0;
  const { client, store } = setup({
    "POST /workshop/snippets": (_q, body) => ({
      id: `proj-new-${++created}`,
      ...body,
      created_at: "2026-12-29T11:00:00Z",
      updated_at: "2026-12-29T11:00:00Z",
    }),
    "PUT /workshop/snippets/proj-new-1": (_q, body) => ({
      id: "proj-new-1",
      name: body.name ?? "Probe",
      kind: body.kind ?? "script",
      code: body.code ?? "return 1",
      created_at: "2026-12-29T11:00:00Z",
      updated_at: "2026-12-29T11:01:00Z",
    }),
    "POST /workshop/library/snippets": (_q, body) => ({
      id: "lib-copy-1",
      ...body,
      created_at: "2026-12-29T11:02:00Z",
      updated_at: "2026-12-29T11:02:00Z",
    }),
    "DELETE /workshop/snippets/proj-new-1": () => ({ id: "proj-new-1" }),
  });

  await store.load();
  const stop = store.watch();
  await store.ready();

  // Create
  const snip = await store.createSnippet({ scope: "project", name: "Probe", kind: "script", code: "return 1" });
  assert.equal(snip.id, "proj-new-1");
  assert.equal(get(store).selected.id, "proj-new-1");

  // Edit draft & save
  store.setDraft("project", "proj-new-1", "return 2");
  assert.equal(get(store).selectedDirty, true);
  await store.saveSnippet("project", "proj-new-1");
  assert.equal(get(store).selectedDirty, false);
  assert.equal(get(store).selected.code, "return 2");

  // Copy to library
  const copied = await store.copySnippet("project", "proj-new-1", "library");
  assert.equal(copied.scope, "library");
  assert.equal(copied.id, "lib-copy-1");
  assert.ok(get(store).librarySnippets.some((s) => s.id === "lib-copy-1"));

  // Library write does not require X-Marasi-Project-Token
  const libCall = client.calls.find((c) => c.method === "POST" && c.path === "/workshop/library/snippets");
  assert.equal(libCall.headers?.["X-Marasi-Project-Token"], undefined);

  // Delete
  await store.deleteSnippet("project", "proj-new-1");
  assert.equal(get(store).projectSnippets.some((s) => s.id === "proj-new-1"), false);
  stop();
});

test("runScript sends a client-generated UUID so stopRun can cancel it while in-flight", async () => {
  let resolveRun;
  const runPromise = new Promise((resolve) => (resolveRun = resolve));
  let stoppedId = null;

  const { client, store } = setup(
    {
      "POST /workshop/run": async (_q, body) => {
        await runPromise;
        return {
          run: sampleRun({
            id: body.id,
            status: "stopped",
            result: null,
            error: "stopped",
            code_snapshot: body.code,
          }),
        };
      },
      "POST /workshop/run/client-uuid-1/stop": () => {
        stoppedId = "client-uuid-1";
        return { id: "client-uuid-1", status: "stopping" };
      },
    },
    { newId: () => "client-uuid-1" },
  );

  await store.load();
  const stop = store.watch();
  await store.ready();

  const pending = store.runScript();
  // Wait microtask for activeRun to be set before POST settles
  await Promise.resolve();
  assert.equal(get(store).activeRun.id, "client-uuid-1");

  await store.stopRun();
  assert.equal(stoppedId, "client-uuid-1");
  const stopCall = client.calls.find((c) => c.path === "/workshop/run/client-uuid-1/stop");
  assert.equal(stopCall.headers["X-Marasi-Project-Token"], PROJECT_TOKEN);

  resolveRun();
  const run = await pending;
  assert.equal(run.id, "client-uuid-1");
  assert.equal(run.status, "stopped");
  assert.equal(get(store).activeRun, null);
  assert.equal(get(store).runs[0].id, "client-uuid-1");

  // Duplicate SSE event for the same run updates in place without duplicating.
  store.onRunCompleted({ run: sampleRun({ id: "client-uuid-1", status: "stopped" }) });
  assert.equal(get(store).runs.filter((r) => r.id === "client-uuid-1").length, 1);

  // Loading a run snapshot updates the selected snippet's editor draft.
  store.loadRunSnapshot("client-uuid-1");
  assert.equal(get(store).selectedCode, "return { ok = true }");
  stop();
});

test("untrusted_pending hook runs zero Lua until explicit trustAndAttachPending click", async () => {
  let attachCalls = 0;
  const { client, store } = setup({
    "GET /workshop/hook": {
      status: "untrusted_pending",
      snippet_id: "snip-hook",
      snippet_name: "Shared Hook",
      scope: "project",
      code_digest: "deadbeef",
      code: "function processRequest(req) end",
    },
    "POST /workshop/hook/attach": (_q, body) => {
      attachCalls++;
      return {
        status: "attached",
        snippet_id: body.snippet_id,
        snippet_name: "Shared Hook",
        scope: body.scope,
        code_digest: "deadbeef",
        hooks: ["request"],
        session: sampleSession({ id: "sess-trusted", snippet_id: body.snippet_id, snippet_name: "Shared Hook", scope: "project", logs: [] }),
      };
    },
    "POST /workshop/hook/detach": () => ({
      status: "detached",
      session: sampleSession({ id: "sess-trusted", detached_at: "2026-12-29T10:10:00Z" }),
    }),
  });

  await store.load();
  assert.equal(attachCalls, 0);
  assert.equal(get(store).hook.status, "untrusted_pending");
  assert.equal(get(store).hook.code, "function processRequest(req) end");
  assert.equal(get(store).hook.codeDigest, "deadbeef");

  await store.trustAndAttachPending();
  assert.equal(attachCalls, 1);
  assert.equal(get(store).hook.status, "attached");
  const attachReq = client.calls.find((c) => c.path === "/workshop/hook/attach");
  assert.deepEqual(attachReq.body, { snippet_id: "snip-hook", scope: "project" });

  await store.detachHook();
  assert.equal(get(store).hook.status, "detached");
});

test("SSE events sync snippets, hook status, and bounded live feed ring", async () => {
  const { store } = setup();
  await store.load();
  const stop = store.watch();
  await store.ready();

  store.onSnippetUpsert({
    scope: "project",
    snippet: sampleProjectSnippet({ id: "snip-sse", name: "From CLI" }),
  });
  assert.ok(get(store).projectSnippets.some((s) => s.id === "snip-sse"));

  store.onSnippetDeleted({ scope: "project", id: "snip-sse" });
  assert.equal(get(store).projectSnippets.some((s) => s.id === "snip-sse"), false);

  store.onHookStatus({
    status: "attached",
    snippet_id: "lib-1",
    snippet_name: "Strip Auth Header",
    scope: "library",
    hooks: ["request"],
    session: sampleSession({ id: "sess-live", logs: [] }),
  });
  assert.equal(get(store).hook.status, "attached");

  // Push an error log entry and verify live session error counter increments (while hits stay honest).
  store.onHookLog({
    session_id: "sess-live",
    snippet_id: "lib-1",
    snippet_name: "Strip Auth Header",
    scope: "library",
    time: "2026-12-29T10:02:59Z",
    level: "error",
    source: "hook",
    text: "attempt to index nil",
  });
  assert.equal(get(store).hook.session.errors, 1);
  assert.equal(get(store).hook.session.hits, 3);

  // Push more than MAX_LIVE_FEED log entries to verify ring cap.
  for (let i = 0; i < MAX_LIVE_FEED + 25; i++) {
    store.onHookLog({
      session_id: "sess-live",
      snippet_id: "lib-1",
      snippet_name: "Strip Auth Header",
      scope: "library",
      time: `2026-12-29T10:03:${String(i % 60).padStart(2, "0")}Z`,
      level: "info",
      source: "print",
      text: `line-${i}`,
    });
  }
  const feed = get(store).liveFeed;
  assert.equal(feed.length, MAX_LIVE_FEED);
  assert.equal(feed[0].text, "line-25");
  assert.equal(feed.at(-1).text, `line-${MAX_LIVE_FEED + 24}`);
  stop();
});

test("promoteSnippet installs a Rig via JSON POST /rigs with approve: true and no unknown fields", async () => {
  const { client, store } = setup({
    "POST /rigs": (_q, body) => ({
      id: "rig-promoted-1",
      name: JSON.parse(body.files["manifest.json"]).name,
      package_id: JSON.parse(body.files["manifest.json"]).id,
      version: "0.1.0",
      status: "enabled",
      enabled: true,
      development: true,
    }),
  });

  await store.load();
  const stop = store.watch();
  await store.ready();

  const promoted = await store.promoteSnippet(get(store).selected, { existingPackageIds: [] });
  assert.equal(promoted.rig.id, "rig-promoted-1");
  assert.equal(promoted.mainFile, "routes.lua");

  const req = client.calls.find((c) => c.method === "POST" && c.path === "/rigs");
  assert.equal(req.headers["X-Marasi-Project-Token"], PROJECT_TOKEN);
  assert.equal(req.body.approve, true);
  assert.equal(Object.hasOwn(req.body, "development"), false, "POST /rigs rejects unknown development field");
  assert.ok(req.body.files["manifest.json"]);
  assert.ok(req.body.files["routes.lua"]);
  stop();
});

test("clear resets project state and resync replaces server data while preserving local selection, filter, and dirty drafts", async () => {
  let serverSnippets = [sampleProjectSnippet()];
  let serverRuns = [sampleRun()];
  let serverHook = { status: "detached" };

  const { store } = setup({
    "GET /workshop/snippets": () => ({ items: serverSnippets }),
    "GET /workshop/runs": () => ({ items: serverRuns }),
    "GET /workshop/hook": () => serverHook,
  });
  await store.load();
  const stop = store.watch();
  await store.ready();

  store.setSearch("traffic");
  store.setKindFilter("script");
  store.setDraft("project", "snip-1", "return { edited = true }");

  // Mutate server responses before resyncing to prove server data is actually replaced.
  serverSnippets = [
    sampleProjectSnippet({ name: "List Traffic (Updated)", code: "return { server = 2 }" }),
    sampleProjectSnippet({ id: "snip-2", name: "From Other Client", code: "return { remote = true }" }),
  ];
  serverRuns = [sampleRun({ id: "run-2", snippet_name: "Remote Run" }), sampleRun()];
  serverHook = {
    status: "attached",
    snippet_id: "lib-1",
    snippet_name: "Strip Auth Header",
    scope: "library",
    hooks: ["request"],
    session: sampleSession({ id: "sess-resync" }),
  };

  await store.resync();
  const after = get(store);
  assert.equal(after.projectSnippets.length, 2);
  assert.equal(after.projectSnippets.find((s) => s.id === "snip-1").name, "List Traffic (Updated)");
  assert.equal(after.runs.length, 2);
  assert.equal(after.hook.status, "attached");
  // Local UI state and dirty draft persist across resync.
  assert.equal(after.search, "traffic");
  assert.equal(after.kindFilter, "script");
  assert.equal(after.selected.id, "snip-1");
  assert.equal(after.selectedCode, "return { edited = true }");
  assert.equal(after.selectedDirty, true);

  store.clear();
  assert.equal(get(store).loaded, false);
  assert.equal(get(store).projectSnippets.length, 0);
  assert.equal(get(store).hook.status, "detached");
  stop();
});

test("attachHook formats refusal with serviceErrorMessage without raw route or error code prefix", async () => {
  const { store } = setup({
    "POST /workshop/hook/attach": () => ({
      status: 400,
      body: { error: "lua_error", message: "hooks.lua:2: unexpected symbol" },
    }),
  });
  await store.load();
  const stop = store.watch();
  await store.ready();

  await assert.rejects(() => store.attachHook({ code: "bad lua" }));
  assert.equal(get(store).hookError, "hooks.lua:2: unexpected symbol");
  stop();
});
