import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createExtensionRoutes } from "../../stores/createExtensionRoutes.js";
import { prettifyRouteInput, routeResultMeta } from "./routeTester.js";

test("prettifyRouteInput formats valid JSON preserving tokens, normalizes blank input to {}, and rejects invalid JSON", () => {
  assert.deepEqual(prettifyRouteInput('{"b":1,"a":[true,2.50]}'), {
    ok: true,
    text: '{\n  "b": 1,\n  "a": [\n    true,\n    2.50\n  ]\n}',
  });

  assert.deepEqual(prettifyRouteInput("   \n  "), { ok: true, text: "{}" });

  const invalid = prettifyRouteInput('{"unclosed": [1, 2');
  assert.equal(invalid.ok, false);
  assert.match(invalid.error, /JSON/i);
});

test("routeResultMeta formats HTTP status, latency, and ok/error tone", () => {
  assert.equal(routeResultMeta(null), null);

  const ok = routeResultMeta({ ok: true, status: 200, ms: 14.2, text: "{}" });
  assert.equal(ok.status, 200);
  assert.equal(ok.latency, "14 ms");
  assert.equal(ok.ok, true);

  const fast = routeResultMeta({ ok: true, status: 200, ms: 0.4, text: "{}" });
  assert.equal(fast.latency, "0.4 ms");

  const err = routeResultMeta({ ok: false, status: 400, ms: 1250, code: "bad_input", message: "limit must be positive" });
  assert.equal(err.status, 400);
  assert.equal(err.latency, "1,250 ms");
  assert.equal(err.ok, false);
});

test("Route Tester invokes exported routes via shared extensionRoutes store with formatted response and latency", async () => {
  const calls = [];
  let clock = 100;
  const routesStore = createExtensionRoutes(
    async (id, name, input, { onAnswer }) => {
      calls.push({ id, name, input });
      clock += 27;
      onAnswer();
      return { hits: 3, ok: true };
    },
    () => clock,
  );

  const rig = {
    id: "rig-1",
    status: "enabled",
    index: {
      routes: {
        summary: { description: "Summarize captured auth headers", readonly: true },
        scan: { description: "Run active probe", readonly: false },
      },
    },
  };

  routesStore.pick(rig.id, "summary");
  const formatted = prettifyRouteInput('{"limit":50}');
  assert.equal(formatted.ok, true);
  routesStore.edit(rig.id, "summary", formatted.text);

  await routesStore.call(rig);

  assert.deepEqual(calls, [{ id: "rig-1", name: "summary", input: { limit: 50 } }]);
  const view = get(routesStore).of(rig);
  assert.equal(view.result.ok, true);
  assert.equal(view.result.status, 200);
  assert.equal(view.result.ms, 27);
  assert.equal(view.result.text, JSON.stringify({ hits: 3, ok: true }, null, 2));
});
