import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createProjectStore } from "./createProjectStore.js";
import {
  createProjectApi,
  newProjectPlan,
  projectMatches,
  projectsFolder,
  projectTarget,
} from "./projectApi.js";
import { openingScreen } from "../lib/openProgress.js";
import { aborted, serviceError } from "../lib/service/errors.js";

const projects = "/cfg/projects";
const scratchpad = `${projects}/scratchpad.marasi`;
const acme = `${projects}/acme.marasi`;

// A fake service client: routes answer from a table, every call is
// recorded, and `emit` sends an event to the handlers `on` registered.
function fakeClient(routes = {}) {
  const calls = [];
  const handlers = new Map();
  const answer = async (method, path, body) => {
    calls.push(body === undefined ? `${method} ${path}` : `${method} ${path} ${JSON.stringify(body)}`);
    const route = routes[`${method} ${path}`];
    if (!route) throw new Error(`no route for ${method} ${path}`);
    return route(body);
  };
  const get = (path) => answer("GET", path);
  // A cancelled call rejects as the service client's does.
  const post = (path, body, query, { signal } = {}) =>
    new Promise((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(aborted(`POST ${path}`)));
      answer("POST", path, body).then(resolve, reject);
    });
  return {
    calls,
    routes,
    get,
    post,
    // One connection all along: a bound call is always live.
    bind: () => ({ live: () => true, get, post }),
    on(name, handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      return () => handlers.set(name, (handlers.get(name) ?? []).filter((h) => h !== handler));
    },
    emit: (name, data) => (handlers.get(name) ?? []).forEach((handler) => handler(data)),
    listening: (name) => (handlers.get(name) ?? []).length,
  };
}

// The routes of a service with the scratchpad open and nothing held, whose
// open of `path` publishes `events` before answering.
function serviceRoutes(client, { held = [], events = [], refuse = null, listed = null, status = null } = {}) {
  return {
    "GET /checkpoint": () => ({ items: held.map((id) => ({ id })), intercept: false, websocket_intercept: false }),
    "GET /service/status": () => status ?? { project: scratchpad, open_websockets: 0 },
    "GET /project/list": () => ({
      items: listed ?? [
        { name: "acme", project: acme, modified_at: "2026-11-06T09:00:00+04:00" },
        { name: "scratchpad", project: scratchpad, modified_at: "2026-11-06T10:00:00+04:00", project_bytes: 4096, pairs: 12 },
      ],
    }),
    "POST /project/open": (body) => {
      const path = body.path ?? `${projects}/${body.name}.marasi`;
      for (const [name, data] of events) client.emit(name, { project: path, ...data });
      if (refuse) throw refuse;
      return { project: path };
    },
  };
}

// The project store over the fake client, with the native prompt answering
// `confirm`, a load that records what it loaded, and timers run by hand.
function setup({ held, events, refuse, listed, status, confirm = true, load = async () => {}, recents = [], loaded = scratchpad } = {}) {
  const routes = {};
  const client = fakeClient(routes);
  Object.assign(routes, serviceRoutes(client, { held, events, refuse, listed, status }));
  const loads = [];
  const prompts = [];
  const promptedWebSockets = [];
  const timers = [];
  const prompt = { answer: async () => confirm };
  const api = createProjectApi(client, {
    confirmSwitch: async (openWebSockets) => {
      prompts.push("Switch Project");
      promptedWebSockets.push(openWebSockets);
      return prompt.answer();
    },
    loadProject: async (path, part) => {
      loads.push(path);
      await load(path, part);
    },
    recentProjects: async () => recents,
  });
  const store = createProjectStore(api, {
    setTimeout: (fn) => timers.push(fn),
    clearTimeout: () => {},
  });
  if (loaded) store.loaded(loaded);
  return { client, store, loads, prompts, promptedWebSockets, timers, confirm: prompt };
}

const locked = () =>
  serviceError({ method: "POST", path: "/project/open", status: 409, body: { error: "project_already_open" } });

const steps = (state) => openingScreen(state.opening).steps.map((step) => `${step.label}:${step.mark}`);

test("loading the service's project names the part it waits on now, and clears it after", async () => {
  const seen = [];
  let finish;
  const { store } = setup({
    load: async (path, part) => {
      part("traffic");
      seen.push(get(store).startupPart?.label);
      part("launchpads");
      part("logs");
      seen.push(get(store).startupPart?.label);
      await new Promise((resolve) => (finish = resolve));
    },
  });

  const loading = store.loadService(acme);
  await new Promise((r) => setTimeout(r, 0));
  finish();
  await loading;

  assert.deepEqual(seen, ["Traffic", "Rigs"]);
  assert.equal(get(store).startupPart, null);
});

test("a failed load of the service's project clears its part", async () => {
  const { store } = setup({
    load: async (path, part) => {
      part("traffic");
      throw new Error("GET /traffic: timeout");
    },
  });

  await assert.rejects(store.loadService(acme), /timeout/);
  assert.equal(get(store).startupPart, null);
});

test("opening a project by name opens it on the service, loads it and reports it opened", async () => {
  const { client, store, loads, prompts, promptedWebSockets } = setup();

  const result = await store.open({ name: "acme" });

  assert.deepEqual(result, { status: "opened", project: { name: "acme", path: acme } });
  assert.deepEqual(client.calls, ["GET /checkpoint", "GET /service/status", 'POST /project/open {"name":"acme"}']);
  assert.deepEqual(prompts, ["Switch Project"]);
  assert.deepEqual(promptedWebSockets, [0]);
  assert.deepEqual(loads, [acme]);
  assert.deepEqual(get(store).loaded, { name: "acme", path: acme });
  assert.equal(get(store).opening, null, "the opening screen closes");
  assert.equal(get(store).generation, 1, "the pages remount on the new project");
});

test("a path from the file picker opens by path", async () => {
  const { client, store } = setup();
  const picked = "/Users/r/Engagements/client.marasi";

  const result = await store.open({ path: picked });

  assert.deepEqual(result.project, { name: "client", path: picked });
  assert.equal(client.calls.at(-1), `POST /project/open {"path":"${picked}"}`);
});

test("a held Checkpoint item refuses the switch before the prompt, and nothing changes", async () => {
  const { client, store, prompts, loads } = setup({ held: ["c1", "c2"] });

  const result = await store.open({ name: "acme" });

  assert.deepEqual(result, { status: "held", ids: ["c1", "c2"] });
  assert.deepEqual(client.calls, ["GET /checkpoint"]);
  assert.deepEqual(prompts, []);
  assert.deepEqual(loads, []);
  assert.equal(get(store).opening, null);
  assert.deepEqual(get(store).loaded, { name: "scratchpad", path: scratchpad });
});

test("a switch cancelled at the unsaved-work prompt opens nothing and shows nothing", async () => {
  const { client, store } = setup({ confirm: false });

  const result = await store.open({ name: "acme" });

  assert.deepEqual(result, { status: "cancelled" });
  assert.deepEqual(client.calls, ["GET /checkpoint", "GET /service/status"]);
  assert.equal(get(store).opening, null);
  assert.equal(get(store).shown, false);
});

test("opening a project passes open_websockets from /service/status to confirmSwitch, and treats absent or invalid values as 0", async () => {
  const two = setup({ status: { project: scratchpad, open_websockets: 2 }, confirm: false });
  assert.deepEqual(await two.store.open({ name: "acme" }), { status: "cancelled" });
  assert.deepEqual(two.promptedWebSockets, [2]);

  const older = setup({ status: { project: scratchpad } });
  assert.equal((await older.store.open({ name: "acme" })).status, "opened");
  assert.deepEqual(older.promptedWebSockets, [0]);

  const nullCount = setup({ status: { project: scratchpad, open_websockets: null } });
  assert.equal((await nullCount.store.open({ name: "acme" })).status, "opened");
  assert.deepEqual(nullCount.promptedWebSockets, [0]);

  // If /service/status fails unexpectedly, fall back to 0 so the switch can still proceed.
  const failing = setup();
  failing.client.routes["GET /service/status"] = () => {
    throw new Error("status hiccup");
  };
  const origError = console.error;
  console.error = () => {};
  try {
    assert.equal((await failing.store.open({ name: "acme" })).status, "opened");
  } finally {
    console.error = origError;
  }
  assert.deepEqual(failing.promptedWebSockets, [0]);
});

test("the opening screen follows the service's project events while the open runs", async () => {
  let during;
  const { store } = setup({
    events: [
      ["project.opening", {}],
      ["project.backing_up", {}],
      ["project.upgrading", { migration: "00022_pair_number.sql", applied: 1, total: 2 }],
    ],
    load: async () => (during = get(store)),
  });

  await store.open({ name: "acme" });

  assert.deepEqual(steps(during), ["Lock:done", "Open:done", "Upgrade:done", "Wait:done", "Loading:current"]);
  assert.deepEqual(openingScreen(during.opening).log, [
    `project.opening project=${acme}`,
    `project.backing_up project=${acme}`,
    `project.upgrading project=${acme} migration=00022_pair_number.sql applied=1 total=2`,
  ]);
});

test("the open stops listening for project events once it ends", async () => {
  const { client, store } = setup();

  await store.open({ name: "acme" });

  for (const name of [
    "project.opening",
    "project.backing_up",
    "project.upgrading",
    "project.waiting",
    "project.opened",
    "project.opening_failed",
  ]) {
    assert.equal(client.listening(name), 0, name);
  }
});

test("the load reports its parts to the opening screen", async () => {
  let during;
  const { store } = setup({
    load: async (path, part) => {
      part("extensions");
      during = get(store);
    },
  });

  await store.open({ name: "acme" });

  assert.equal(openingScreen(during.opening).load.part, "Rigs");
});

test("a quick switch never shows the screen; a slow one shows it once the delay passes", async () => {
  let release;
  const { store, timers } = setup({ load: () => new Promise((resolve) => (release = resolve)) });

  const pending = store.open({ name: "acme" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(get(store).shown, false);
  assert.equal(timers.length, 1);
  timers[0]();
  assert.equal(get(store).shown, true);
  release();
  await pending;
  assert.equal(get(store).shown, false);
});

test("a locked project fails the Lock step, keeps the open project loaded, and lists the service's projects", async () => {
  const { store, loads } = setup({
    events: [
      ["project.opening", {}],
      ["project.opening_failed", { error: `project already open: ${acme}` }],
    ],
    refuse: locked(),
  });

  const result = await store.open({ name: "acme" });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(result.status, "failed");
  assert.deepEqual(loads, []);
  const state = get(store);
  assert.equal(state.shown, true, "a failure always shows");
  assert.deepEqual(steps(state), ["Locked:failed", "Open:todo", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  const screen = openingScreen(state.opening);
  assert.deepEqual(screen.project, { name: "acme", path: acme });
  assert.deepEqual(screen.actions, { stayIn: "scratchpad", tryAgain: true });
  assert.deepEqual(screen.choices, [], "the target and the open project aren't choices");
  assert.deepEqual(state.opening.recents.map((r) => r.name), ["scratchpad", "acme"]);

  store.stay();
  assert.equal(get(store).opening, null);
  assert.deepEqual(get(store).loaded, { name: "scratchpad", path: scratchpad });
});

test("Try again re-runs the failed open", async () => {
  const { client, store } = setup({ refuse: locked() });
  await store.open({ name: "acme" });

  await store.retry();

  assert.equal(client.calls.filter((call) => call.startsWith("POST /project/open")).length, 2);
});

test("a load that fails after the switch leaves the target as the project to stay in", async () => {
  const { store } = setup({
    load: async () => {
      throw new Error("loading Home: boom");
    },
  });

  const result = await store.open({ name: "acme" });

  assert.equal(result.status, "failed");
  assert.deepEqual(openingScreen(get(store).opening).actions, { stayIn: "acme", tryAgain: false });
  store.stay();
  assert.deepEqual(get(store).loaded, { name: "acme", path: acme });
});

test("the service's projects list as recents, most recent first", async () => {
  const { store } = setup();

  assert.deepEqual((await store.list()).projects, [
    { name: "scratchpad", path: scratchpad, modifiedAt: "2026-11-06T10:00:00+04:00", size: 4096, pairs: 12 },
    { name: "acme", path: acme, modifiedAt: "2026-11-06T09:00:00+04:00", size: null, pairs: null },
  ]);
});

// The store over a service whose project list answers `items`.
const listing = (items, recents = []) => setup({ listed: items, recents }).store;

test("a listed project's size and request count are null when the service reports none or no number", async () => {
  const listed = await listing([
    { name: "a", project: "/p/a.marasi", modified_at: "2026-11-06T10:00:00Z", project_bytes: 2048, pairs: 0 },
    { name: "b", project: "/p/b.marasi", modified_at: "2026-11-06T09:00:00Z", project_bytes: null, pairs: null },
    { name: "c", project: "/p/c.marasi", modified_at: "2026-11-06T08:00:00Z", project_bytes: "big", pairs: 7 },
  ]).list();

  assert.deepEqual(
    listed.projects.map(({ name, size, pairs }) => ({ name, size, pairs })),
    [
      { name: "a", size: 2048, pairs: 0 },
      { name: "b", size: null, pairs: null },
      { name: "c", size: null, pairs: 7 },
    ],
  );
  assert.equal(listed.manages, true);
});

test("a list with no pairs field anywhere is an older service, which can't manage projects", async () => {
  const older = await listing([{ name: "a", project: "/p/a.marasi", modified_at: "2026-11-06T10:00:00Z" }]).list();

  assert.equal(older.manages, false);
  assert.deepEqual(older.projects.map(({ size, pairs }) => [size, pairs]), [[null, null]]);
});

test("an empty list assumes the service manages projects", async () => {
  assert.equal((await listing([]).list()).manages, true);
});

test("a recent project the service doesn't list has no size or count", async () => {
  const listed = await listing(
    [{ name: "a", project: "/p/a.marasi", modified_at: "2026-11-06T10:00:00Z", project_bytes: 10, pairs: 1 }],
    [
      { name: "far", path: "/srv/far.marasi", opened: "2026-11-06T11:00:00Z" },
      { name: "a", path: "/p/a.marasi", opened: "2026-11-06T08:00:00Z" },
    ],
  ).list();

  assert.deepEqual(
    listed.projects.map(({ name, size, pairs }) => [name, size, pairs]),
    [
      ["far", null, null],
      ["a", 10, 1],
    ],
  );
});

test("this connection's recent projects list first, then the service's others", async () => {
  const client = "/srv/client.marasi";
  const { store } = setup({
    recents: [
      { name: "client", path: client, opened: "2026-11-06T11:00:00Z" },
      { name: "acme", path: acme, opened: "2026-11-06T08:00:00Z" },
    ],
  });

  assert.deepEqual((await store.list()).projects, [
    { name: "client", path: client, modifiedAt: "2026-11-06T11:00:00Z", size: null, pairs: null },
    { name: "acme", path: acme, modifiedAt: "2026-11-06T08:00:00Z", size: null, pairs: null },
    { name: "scratchpad", path: scratchpad, modifiedAt: "2026-11-06T10:00:00+04:00", size: 4096, pairs: 12 },
  ]);
});

test("the project picker reads the held Checkpoint items from the service", async () => {
  assert.deepEqual(await setup({ held: ["c1"] }).store.held(), ["c1"]);
  assert.deepEqual(await setup().store.held(), []);
});

test("what the picker gives opens by path when it names a directory, else by name", () => {
  assert.deepEqual(projectTarget("acme"), { name: "acme" });
  assert.deepEqual(projectTarget(" acme.marasi "), { name: "acme" });
  assert.deepEqual(projectTarget("/Users/r/client.marasi"), { path: "/Users/r/client.marasi" });
  assert.deepEqual(projectTarget("/Users/r/client"), { path: "/Users/r/client.marasi" });
  assert.deepEqual(projectTarget("C:\\Users\\r\\client.marasi"), { path: "C:\\Users\\r\\client.marasi" });
});

test("a listed project the picker gives opens its exact path, whatever its name", () => {
  const engagement = { name: "engagement", path: "/tmp/engagement.marasi", modifiedAt: "" };
  assert.deepEqual(projectTarget(engagement), { path: "/tmp/engagement.marasi" });
  assert.deepEqual(projectTarget({ name: "acme", path: acme }), { path: acme });
});

test("reloading the project the service has open loads it afresh, without opening or prompting", async () => {
  const { client, store, loads, prompts } = setup();

  const result = await store.reload(acme);

  assert.deepEqual(result, { status: "opened", project: { name: "acme", path: acme } });
  assert.deepEqual(client.calls, [], "the service already has it open");
  assert.deepEqual(prompts, [], "the connection store asked already");
  assert.deepEqual(loads, [acme]);
  assert.deepEqual(get(store).loaded, { name: "acme", path: acme });
  assert.equal(get(store).generation, 1, "the pages remount");
});

test("a reload that fails shows the opening screen's failure", async () => {
  const { store } = setup({
    load: async () => {
      throw new Error("GET /dashboard: fetch failed");
    },
  });

  const result = await store.reload(acme);

  assert.equal(result.status, "failed");
  assert.equal(get(store).shown, true);
});

// Following opens another client (the CLI, another app) starts.
function following(options) {
  const env = setup(options);
  const opened = [];
  const failed = [];
  const stop = env.store.follow({
    opened: (path) => opened.push(path),
    failed: (name, error) => failed.push([name, error]),
  });
  return { ...env, opened, failed, stop };
}

test("an open another client starts shows the opening screen, following the service's steps", () => {
  const { client, store, timers } = following();

  client.emit("project.opening", { project: acme });
  client.emit("project.backing_up", { project: acme });
  assert.deepEqual(steps(get(store)), ["Lock:done", "Open:done", "Backing up:current", "Wait:todo", "Load:todo"]);
  client.emit("project.upgrading", { project: acme, migration: "00022_pair_number.sql", applied: 1, total: 2 });

  const state = get(store);
  assert.equal(state.shown, false, "a quick open never shows it");
  timers.at(-1)();
  assert.equal(get(store).shown, true);
  assert.deepEqual(steps(get(store)), ["Lock:done", "Open:done", "Upgrading:current", "Wait:todo", "Load:todo"]);
  assert.deepEqual(openingScreen(state.opening).project, { name: "acme", path: acme });
  assert.deepEqual(get(store).loaded, { name: "scratchpad", path: scratchpad }, "the pages stay until the load");
});

test("another client's rename, duplicate or delete isn't an open to follow", () => {
  const { client, store, timers, opened, failed } = following();

  client.emit("project.renamed", { name: "acme", project: acme, new_name: "beta", new_project: "/cfg/projects/beta.marasi" });
  client.emit("project.duplicated", { name: "acme", project: acme, new_name: "acme-copy", new_project: "/cfg/projects/acme-copy.marasi" });
  client.emit("project.deleted", { name: "acme", project: acme });
  timers.forEach((fire) => fire());

  assert.equal(get(store).opening, null);
  assert.equal(get(store).shown, false);
  assert.deepEqual([opened, failed], [[], []]);
});

test("another client's opened project is handed on to load, once", () => {
  const { client, opened, loads } = following();

  client.emit("project.opening", { project: acme });
  client.emit("project.opened", { project: acme });

  assert.deepEqual(opened, [acme]);
  assert.deepEqual(loads, [], "the connection store loads it, after asking");
});

test("another client's open that fails closes the screen, keeps the pages and reports it", () => {
  const { client, store, failed } = following();

  client.emit("project.opening", { project: acme });
  client.emit("project.opening_failed", { project: acme, error: `project already open: ${acme}` });

  assert.equal(get(store).opening, null);
  assert.equal(get(store).shown, false);
  assert.deepEqual(get(store).loaded, { name: "scratchpad", path: scratchpad });
  assert.deepEqual(failed, [["acme", `project already open: ${acme}`]]);
});

test("the app's own open isn't followed as another client's", async () => {
  const { store, opened, failed } = following({
    events: [
      ["project.opening", {}],
      ["project.opened", {}],
    ],
  });

  await store.open({ name: "acme" });

  assert.deepEqual(opened, []);
  assert.deepEqual(failed, []);
  assert.deepEqual(get(store).loaded, { name: "acme", path: acme });
});

test("a project another client opens while one loads is handed on once that load ends", async () => {
  let during;
  const { client, store, opened } = following({
    load: async () => {
      for (const path of during) client.emit("project.opened", { project: path });
      assert.deepEqual(opened, [], "not before");
    },
  });

  during = [scratchpad];
  await store.reload(acme);
  assert.deepEqual(opened.splice(0), [scratchpad], "it was switched back meanwhile");

  during = [acme, scratchpad];
  await store.reload(scratchpad);
  await store.reload(scratchpad);
  assert.deepEqual(opened, [], "it ended on the one that loaded");
});

test("a project another client opens during the first load is handed on after it too", async () => {
  const { client, store, opened } = following({ loaded: null, load: async () => client.emit("project.opened", { project: acme }) });

  await store.loadService(scratchpad);

  assert.deepEqual(opened, [acme]);
});

test("events for the loaded project aren't a switch, and close a followed screen", () => {
  const { client, store, opened } = following();

  client.emit("project.opened", { project: scratchpad });
  assert.deepEqual(opened, []);

  client.emit("project.opening", { project: acme });
  client.emit("project.opened", { project: scratchpad });
  assert.equal(get(store).opening, null, "the service went back to the loaded project");
});

test("following stops when asked", () => {
  const { client, opened, stop } = following();

  stop();
  client.emit("project.opened", { project: acme });

  assert.deepEqual(opened, []);
  assert.equal(client.listening("project.opened"), 0);
});

test("staying at the prompt closes the followed screen, and the full load replaces it", async () => {
  const { client, store, loads } = following();
  client.emit("project.opening", { project: acme });
  client.emit("project.opened", { project: acme });

  store.closeFollowed();
  assert.equal(get(store).opening, null);
  assert.deepEqual(get(store).loaded, { name: "scratchpad", path: scratchpad });

  client.emit("project.opening", { project: acme });
  await store.reload(acme);
  assert.deepEqual(loads, [acme]);
  assert.deepEqual(get(store).loaded, { name: "acme", path: acme });
  assert.equal(get(store).opening, null);
});

test("closing the followed screen leaves a failed open of the app's own alone", async () => {
  const { store } = following({ refuse: locked() });
  await store.open({ name: "acme" });

  store.closeFollowed();

  assert.equal(get(store).opening?.failure?.kind, "locked");
});

test("a late event of the app's own failed open isn't another client's", async () => {
  const { client, store, failed } = following({ refuse: locked() });
  await store.open({ name: "acme" });

  client.emit("project.opening", { project: acme });
  client.emit("project.opening_failed", { project: acme, error: "project already open" });

  assert.deepEqual(failed, []);
  assert.equal(get(store).opening?.failure?.kind, "locked", "the app's failure screen stays");
});

test("another client's open waiting on held Checkpoint items leaves the pages reachable", () => {
  const { client, store, timers } = following();
  client.emit("project.opening", { project: acme });
  client.emit("project.waiting", { project: acme, waiting_for: [{ kind: "checkpoint", id: "c1", type: "request", summary: "GET /a" }] });

  timers.forEach((fire) => fire());

  assert.equal(get(store).shown, false, "the screen would cover the items the service waits for");
  client.emit("project.waiting", { project: acme, waiting_for: [{ kind: "work", count: 1 }] });
  assert.equal(get(store).shown, true, "other waits show it");
});

test("another client opening the project the app's own open failed on is still followed", async () => {
  const { client, store, opened } = following({ refuse: locked() });
  await store.open({ name: "acme" });

  client.emit("project.opened", { project: acme });

  assert.deepEqual(opened, [acme]);
});

test("New Project creates a fresh name in the service's projects folder", () => {
  const named = [
    { name: "acme", path: acme },
    { name: "scratchpad", path: scratchpad },
  ];
  assert.equal(projectsFolder(named), projects);
  assert.equal(projectsFolder([]), null);
  assert.deepEqual(newProjectPlan({ name: " client-x.marasi ", named }), {
    name: "client-x",
    target: { name: "client-x" },
    path: `${projects}/client-x.marasi`,
  });
  // Unknown folder: still created by name, the path just isn't shown.
  assert.deepEqual(newProjectPlan({ name: "client-x" }), { name: "client-x", target: { name: "client-x" }, path: null });
});

test("New Project refuses a name it would open instead of create", () => {
  const named = [{ name: "acme", path: acme }];
  assert.deepEqual(newProjectPlan({ name: "ACME", named }), { error: "ACME already exists" });
  assert.deepEqual(newProjectPlan({ name: "  ", named }), { error: "Name the project" });
  assert.ok(newProjectPlan({ name: "a/b", named }).error);
  assert.ok(newProjectPlan({ name: "..", named }).error);
});

test("New Project in a chosen folder opens its path, with the folder's separator", () => {
  // The projects folder's names don't stop a project elsewhere.
  assert.deepEqual(newProjectPlan({ name: "acme", folder: "/work/engagements/", named: [{ name: "acme", path: acme }] }), {
    name: "acme",
    target: { path: "/work/engagements/acme.marasi" },
    path: "/work/engagements/acme.marasi",
  });
  assert.equal(newProjectPlan({ name: "acme", folder: "C:\\Work" }).path, "C:\\Work\\acme.marasi");
});

test("namedProjects lists only the service's projects folder", async () => {
  const client = fakeClient({ "GET /project/list": () => ({ items: [{ name: "acme", project: acme, modified_at: "2026-01-01T00:00:00Z" }] }) });
  const api = createProjectApi(client, { recentProjects: async () => [{ name: "elsewhere", path: "/x/elsewhere.marasi" }] });
  assert.deepEqual(await api.namedProjects(), [{ name: "acme", path: acme }]);
});

// A store whose opens wait: `opens` holds each POST /project/open in order,
// answered with `resolve({project})` or `reject(error)`; `service.project`
// is what GET /service/status answers.
function opening({ load, held = [], confirm = async () => true } = {}) {
  const service = { project: scratchpad, held };
  const fake = following({ load });
  const opens = [];
  fake.client.routes["POST /project/open"] = (body) =>
    new Promise((resolve, reject) => opens.push({ body, resolve, reject }));
  fake.client.routes["GET /service/status"] = () => ({ project: service.project });
  fake.client.routes["GET /checkpoint"] = () => ({ items: service.held.map((id) => ({ id })) });
  fake.confirm.answer = confirm;
  return { ...fake, opens, service };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const beta = `${projects}/beta.marasi`;

test("a project chosen while another opens cancels that open and is the one loaded", async () => {
  const { client, store, opens, loads, opened, failed, timers } = opening();
  const first = store.open({ path: acme });
  await tick();
  client.emit("project.opening", { project: acme });
  timers.forEach((fire) => fire());

  const second = store.open({ path: beta });
  await tick();

  assert.deepEqual(await first, { status: "superseded" }, "its POST was cancelled");
  assert.equal(get(store).opening.path, beta);
  assert.equal(get(store).shown, true, "the screen stays up between the two");
  assert.equal(openingScreen(get(store).opening).sentence, "Waiting for acme.");
  client.emit("project.opening_failed", { project: acme, error: "context canceled" });
  client.emit("project.opening", { project: beta });
  assert.equal(openingScreen(get(store).opening).sentence, "Opening the database.");
  opens[1].resolve({ project: beta });

  assert.equal((await second).status, "opened");
  assert.deepEqual(loads, [beta]);
  assert.deepEqual(get(store).loaded, { name: "beta", path: beta });
  assert.deepEqual([opened, failed], [[], []]);
});

test("a cancelled open's last event arriving after the next one loaded says nothing", async () => {
  const { client, store, opens, failed } = opening();
  store.open({ path: acme });
  await tick();
  const second = store.open({ path: beta });
  await tick();
  opens[1].resolve({ project: beta });
  await second;

  client.emit("project.opening_failed", { project: acme, error: "context canceled" });
  assert.deepEqual(failed, []);

  client.emit("project.opening_failed", { project: acme, error: "locked" });
  assert.equal(failed.length, 1, "a later failure is another client's");
});

test("a switch refused or cancelled while another project opens leaves that open alone", async () => {
  const { store, opens, service, confirm } = opening();
  const first = store.open({ path: acme });
  await tick();

  service.held = ["c1"];
  assert.deepEqual(await store.open({ path: beta }), { status: "held", ids: ["c1"] });
  service.held = [];
  confirm.answer = async () => false;
  assert.deepEqual(await store.open({ path: beta }), { status: "cancelled" });

  opens[0].resolve({ project: acme });
  assert.equal((await first).status, "opened");
  assert.equal(opens.length, 1);
});

test("choosing the project already opening lets it go on", async () => {
  const { store, opens } = opening();
  const first = store.open({ name: "acme" });
  await tick();

  assert.deepEqual(await store.open({ name: "acme" }), { status: "opening" });

  opens[0].resolve({ project: acme });
  assert.equal((await first).status, "opened");
  assert.equal(opens.length, 1);
});

test("a failed switch stays in the project the service ended on, loading it", async () => {
  const { store, opens, loads, service } = opening();
  store.open({ path: acme });
  await tick();
  // The service had switched to acme before the cancel reached it.
  service.project = acme;
  const second = store.open({ path: beta });
  await tick();
  opens[1].reject(locked());

  assert.equal((await second).status, "failed");
  assert.equal(openingScreen(get(store).opening).actions.stayIn, "acme");
  assert.equal((await store.stay()).status, "opened");
  assert.deepEqual(loads, [acme]);
  assert.deepEqual(get(store).loaded, { name: "acme", path: acme });
});

test("a failed switch after a cancelled open stays in the loaded project without loading it again", async () => {
  const { store, opens, loads } = opening();
  store.open({ path: acme });
  await tick();
  const second = store.open({ path: beta });
  await tick();
  opens[1].reject(locked());
  await second;

  assert.equal(openingScreen(get(store).opening).actions.stayIn, "scratchpad");
  assert.equal(await store.stay(), null);
  assert.deepEqual(loads, []);
  assert.equal(get(store).opening, null);
});

test("a failed switch out of a project part way through loading loads it afresh on staying", async () => {
  let block = true;
  const { store, opens, loads, service } = opening({ load: () => (block ? new Promise(() => {}) : undefined) });
  store.open({ path: acme });
  await tick();
  service.project = acme;
  opens[0].resolve({ project: acme });
  await tick();
  assert.deepEqual(loads, [acme]);

  const second = store.open({ path: beta });
  await tick();
  opens[1].reject(locked());
  await second;
  block = false;

  assert.equal((await store.stay()).status, "opened");
  assert.deepEqual(loads, [acme, acme]);
});

test("a project chosen while another client's open is followed opens after it", async () => {
  const { client, store, opens, opened } = opening();
  client.emit("project.opening", { project: acme });

  const second = store.open({ path: beta });
  await tick();
  client.emit("project.opened", { project: acme });
  assert.deepEqual(opened, [], "the app doesn't load it on the way");
  opens[0].resolve({ project: beta });

  assert.equal((await second).status, "opened");
  assert.deepEqual(get(store).loaded, { name: "beta", path: beta });
});

test("the screen uncovers Checkpoint for the items an open waits for, and returns once it goes on", async () => {
  const { client, store, opens, timers } = opening();
  const first = store.open({ path: acme });
  await tick();
  timers.forEach((fire) => fire());
  const waiting = (id) => ({ project: acme, waiting_for: [{ kind: "checkpoint", id, type: "request", summary: "GET /a" }] });
  client.emit("project.waiting", waiting("c1"));
  assert.equal(get(store).shown, true);

  store.uncover();
  client.emit("project.waiting", waiting("c2"));
  assert.equal(get(store).shown, false);

  client.emit("project.opened", { project: acme });
  assert.equal(get(store).shown, true);
  opens[0].resolve({ project: acme });
  await first;
  assert.equal(get(store).opening, null);
});
