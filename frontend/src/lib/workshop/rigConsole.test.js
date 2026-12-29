import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createRigEvents } from "../../stores/createRigEvents.js";
import { CONSOLE_FILTERS, formatRigEventText, mergeConsoleEntries } from "./rigConsole.js";

test("createRigEvents batches live rig.event payloads per rig, caps length, and supports clearRig/clear", () => {
  const scheduled = [];
  let tick = 0;
  const store = createRigEvents({
    schedule: (fn) => {
      scheduled.push(fn);
      return () => {};
    },
    now: () => `2026-12-29T12:00:0${tick++}.000Z`,
    maxEvents: 3,
  });

  store.onEvent({ id: "rig-1", event: "finding_hint", payload: { path: "/admin" } });
  store.onEvent({ id: "rig-2", event: "notify", payload: { message: "hi" } });
  store.onEvent({ id: "rig-1", event: "tick", payload: 1 });
  store.onEvent({ id: "rig-1", event: "tick", payload: 2 });
  store.onEvent({ id: "rig-1", event: "tick", payload: 3 });

  // Flush batched update.
  while (scheduled.length) scheduled.shift()();

  const state = get(store);
  assert.equal(state["rig-1"].length, 3);
  assert.deepEqual(
    state["rig-1"].map((e) => e.payload),
    [1, 2, 3],
  );
  assert.equal(state["rig-2"].length, 1);

  store.clearRig("rig-1");
  assert.equal(get(store)["rig-1"], undefined);
  assert.equal(get(store)["rig-2"].length, 1);

  store.clear();
  assert.deepEqual(get(store), {});
});

test("formatRigEventText formats named events with object, scalar, or empty payloads cleanly", () => {
  assert.equal(formatRigEventText("notify", { message: "Alert" }), 'notify {"message":"Alert"}');
  assert.equal(formatRigEventText("ping", "ok"), "ping ok");
  assert.equal(formatRigEventText("ready", null), "ready");
  assert.equal(formatRigEventText("ready", undefined), "ready");
});

test("mergeConsoleEntries merges rig.log, rig.event, and interface logs chronologically with filtering and Clear keys", () => {
  assert.deepEqual(
    CONSOLE_FILTERS.map((f) => f.key),
    ["all", "lua", "event", "interface"],
  );

  const luaLogs = [
    { time: "2026-12-29T12:00:01.000Z", level: "info", source: "hooks", text: "Intercepted /api/login" },
    { time: "2026-12-29T12:00:04.000Z", level: "error", source: "routes", text: "nil dereference" },
  ];
  const rigEvents = [
    { seq: 1, time: "2026-12-29T12:00:02.000Z", event: "token_found", payload: { header: "Authorization" } },
  ];
  const ifaceLogs = [
    { time: "2026-12-29T12:00:03.000Z", level: "warn", source: "interface", text: "Chart container resized" },
  ];

  const all = mergeConsoleEntries({ luaLogs, rigEvents, interfaceLogs: ifaceLogs, filter: "all" });
  assert.deepEqual(all.counts, { all: 4, lua: 2, event: 1, interface: 1 });
  assert.deepEqual(
    all.filtered.map((r) => [r.category, r.sourceLabel, r.level]),
    [
      ["lua", "hooks", "info"],
      ["event", "token_found", "event"],
      ["interface", "interface", "warn"],
      ["lua", "routes", "error"],
    ],
  );

  const onlyEvents = mergeConsoleEntries({ luaLogs, rigEvents, interfaceLogs: ifaceLogs, filter: "event" });
  assert.equal(onlyEvents.filtered.length, 1);
  assert.equal(onlyEvents.filtered[0].text, 'token_found {"header":"Authorization"}');

  const onlyInterface = mergeConsoleEntries({ luaLogs, rigEvents, interfaceLogs: ifaceLogs, filter: "interface" });
  assert.equal(onlyInterface.filtered.length, 1);
  assert.equal(onlyInterface.filtered[0].text, "Chart container resized");

  // Simulate clicking Clear: hide every currently visible entry, then add a fresh line.
  const clearedKeys = new Set(all.entries.map((entry) => entry.key));
  const afterClear = mergeConsoleEntries({
    luaLogs: [...luaLogs, { time: "2026-12-29T12:00:04.000Z", level: "info", source: "hooks", text: "Fresh after clear" }],
    rigEvents,
    interfaceLogs: ifaceLogs,
    filter: "all",
    clearedKeys,
  });
  assert.deepEqual(afterClear.counts, { all: 1, lua: 1, event: 0, interface: 0 });
  assert.equal(afterClear.filtered[0].text, "Fresh after clear");
});
