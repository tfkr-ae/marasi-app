import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createInterfaceLogs, withInterfaceLines } from "./createInterfaceLogs.js";

test("an interface's lines are kept apart from other extensions', up to 500, and go with the project", () => {
  let run;
  let n = 0;
  const logs = createInterfaceLogs({ schedule: (callback) => (run = callback), now: () => `t${++n}` });
  for (let i = 0; i < 510; i++) logs.add("a", { level: "error", text: `line ${i}` });
  logs.add("b", { level: "warn", text: "other" });
  assert.deepEqual(get(logs), {});
  run();
  assert.equal(get(logs).a.length, 500);
  assert.deepEqual(get(logs).a[0], { time: "t11", level: "error", source: "interface", text: "line 10" });
  assert.equal(get(logs).b.length, 1);
  logs.add("a", { level: "info", text: "late" });
  logs.clear();
  run();
  assert.deepEqual(get(logs), {});
});

test("an interface's lines join Marasi's by time, whose clock counts finer", () => {
  const line = (time, text) => ({ time, text });
  const marasi = [line("2026-12-28T10:00:00.123456789Z", "one"), line("2026-12-28T10:00:02Z", "three")];
  assert.deepEqual(withInterfaceLines(marasi, [line("2026-12-28T10:00:01.000Z", "two")]).map((l) => l.text), ["one", "two", "three"]);
});
