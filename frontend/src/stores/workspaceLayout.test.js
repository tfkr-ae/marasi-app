import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { WORKSPACE_AREAS } from "../lib/workspaceLayout.js";
import { createWorkspaceLayout } from "./createWorkspaceLayout.js";

function fakeApi(saved = {}) {
  const api = {
    saved: structuredClone(saved),
    calls: [],
    get: async () => structuredClone(api.saved),
    save: async (area, fields) => {
      api.calls.push(["save", area, { ...fields }]);
      if (Object.keys(fields).length === 0) delete api.saved[area];
      else api.saved[area] = { ...fields };
    },
    reset: async () => {
      api.calls.push(["reset"]);
      api.saved = {};
    },
  };
  return api;
}

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

test("a saved layout loads on read, sanitized field by field", async () => {
  const api = fakeApi({
    ledger_dock: { width: 9999, collapsed: true },
    ledger_drawer: { split: 0.6, leftExpanded: "yes" },
    armory_drawer: { split: 0.01 },
    launchpad_dock: { autoHide: true, advanced: true, groupLaunchpads: "host", groupEntries: "status" },
  });
  const layout = createWorkspaceLayout(api, { delay: 1 });
  await layout.read();
  assert.deepEqual(get(layout.areas.ledger_dock), { width: 560, collapsed: true });
  assert.deepEqual(get(layout.areas.ledger_drawer), { split: 0.6, leftExpanded: false, rightExpanded: false });
  assert.deepEqual(get(layout.areas.armory_drawer), { split: 0.15 });
  assert.deepEqual(get(layout.areas.launchpad_dock), {
    width: 320,
    collapsed: false,
    autoHide: true,
    advanced: true,
    groupLaunchpads: "host",
    groupEntries: "status",
  });
  assert.equal(get(layout.isDefault), false);
  assert.deepEqual(api.calls, [], "loading saves nothing");
});

test("a change saves once it settles, and only what differs from the defaults", async () => {
  const api = fakeApi();
  const layout = createWorkspaceLayout(api, { delay: 1 });
  layout.areas.ledger_drawer.set({ split: 0.5 });
  layout.areas.ledger_drawer.set({ split: 0.55 });
  layout.areas.ledger_drawer.set({ split: 0.6 });
  await tick();
  assert.deepEqual(api.calls, [["save", "ledger_drawer", { split: 0.6, leftExpanded: false, rightExpanded: false }]]);

  layout.areas.ledger_drawer.set({ split: WORKSPACE_AREAS.ledger_drawer.defaults.split });
  await tick();
  assert.deepEqual(api.calls.at(-1), ["save", "ledger_drawer", {}]);
  assert.equal(get(layout.isDefault), true);
});

test("the Launchpad's Advanced is off until turned on, and is saved beside auto-hide", async () => {
  const api = fakeApi();
  const layout = createWorkspaceLayout(api, { delay: 1 });
  assert.equal(get(layout.areas.launchpad_dock).advanced, false);
  layout.areas.launchpad_dock.set({ advanced: true });
  await tick();
  assert.deepEqual(api.saved.launchpad_dock, {
    width: 320,
    collapsed: false,
    autoHide: false,
    advanced: true,
    groupLaunchpads: "flat",
    groupEntries: "none",
  });
});

test("Launchpad grouping choices persist, sanitize unknown values to defaults, and reset", async () => {
  const api = fakeApi({
    launchpad_dock: { groupLaunchpads: "unknown", groupEntries: 42 },
  });
  const layout = createWorkspaceLayout(api, { delay: 1 });
  await layout.read();
  assert.equal(get(layout.areas.launchpad_dock).groupLaunchpads, "flat");
  assert.equal(get(layout.areas.launchpad_dock).groupEntries, "none");
  assert.equal(get(layout.isDefault), true);

  for (const mode of ["status", "url", "length", "none"]) {
    layout.areas.launchpad_dock.set({ groupEntries: mode });
    assert.equal(get(layout.areas.launchpad_dock).groupEntries, mode);
  }
  layout.areas.launchpad_dock.set({ groupLaunchpads: "host", groupEntries: "url" });
  await tick();
  assert.deepEqual(api.saved.launchpad_dock, {
    width: 320,
    collapsed: false,
    autoHide: false,
    advanced: false,
    groupLaunchpads: "host",
    groupEntries: "url",
  });
  assert.equal(get(layout.isDefault), false);

  // Unknown set values fall back cleanly to defaults.
  layout.areas.launchpad_dock.set({ groupLaunchpads: "bogus", groupEntries: "bogus" });
  assert.equal(get(layout.areas.launchpad_dock).groupLaunchpads, "flat");
  assert.equal(get(layout.areas.launchpad_dock).groupEntries, "none");

  layout.areas.launchpad_dock.set({ groupLaunchpads: "host", groupEntries: "status" });
  await layout.reset();
  assert.equal(get(layout.areas.launchpad_dock).groupLaunchpads, "flat");
  assert.equal(get(layout.areas.launchpad_dock).groupEntries, "none");
  assert.equal(get(layout.isDefault), true);
});

test("setting the same value saves nothing", async () => {
  const api = fakeApi();
  const layout = createWorkspaceLayout(api, { delay: 1 });
  layout.areas.checkpoint_dock.set(get(layout.areas.checkpoint_dock));
  await tick();
  assert.deepEqual(api.calls, []);
});

test("reset puts every area back and drops pending saves", async () => {
  const api = fakeApi({ armory_dock: { width: 420, collapsed: false } });
  const layout = createWorkspaceLayout(api, { delay: 1 });
  await layout.read();
  layout.areas.logbook_dock.set({ collapsed: true });
  await layout.reset();
  await tick();
  assert.deepEqual(get(layout.areas.armory_dock), WORKSPACE_AREAS.armory_dock.defaults);
  assert.deepEqual(get(layout.areas.logbook_dock), WORKSPACE_AREAS.logbook_dock.defaults);
  assert.deepEqual(api.calls, [["reset"]]);
  assert.deepEqual(api.saved, {});
  assert.equal(get(layout.isDefault), true);
});

test("flush saves a waiting change now", async () => {
  const api = fakeApi();
  const layout = createWorkspaceLayout(api, { delay: 10_000 });
  layout.areas.armory_dock.set({ width: 350 });
  await layout.flush();
  assert.deepEqual(api.saved, { armory_dock: { width: 350, collapsed: false } });
});

test("a failed read keeps the defaults", async (t) => {
  const api = fakeApi();
  api.get = async () => {
    throw new Error("offline");
  };
  const layout = createWorkspaceLayout(api, { delay: 1 });
  t.mock.method(console, "error", () => {});
  await layout.read();
  assert.equal(get(layout.isDefault), true);
});
