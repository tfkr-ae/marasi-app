// Rail tile badges (live-only Lua `badge` events + JS `ui.set_badge`),
// presentation formatting, and focus bus lifecycle (project switch, disable, uninstall).
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { interfaceTileBadge, normalizeBadge } from "../lib/extensions/interface/badge.js";
import { createInterfaceBadges } from "./createInterfaceBadges.js";
import { createInterfaceFocus } from "./createInterfaceFocus.js";

test("normalizeBadge defaults tone to neutral and treats zero/empty/null as clear", () => {
  assert.deepEqual(normalizeBadge({ count: 4 }), { count: 4, dot: false, tone: "neutral" });
  assert.deepEqual(normalizeBadge({ dot: true, tone: "warning" }), { count: 0, dot: true, tone: "warning" });
  assert.deepEqual(normalizeBadge({ count: 2, dot: true, tone: "error" }), { count: 2, dot: true, tone: "error" });
  assert.deepEqual(normalizeBadge({ count: 1, tone: "bogus" }), { count: 1, dot: false, tone: "neutral" });
  for (const clear of [null, undefined, {}, { count: 0 }, { dot: false }, { count: 0, dot: false, tone: "error" }, { count: -3 }, []]) {
    assert.equal(normalizeBadge(clear), null, JSON.stringify(clear));
  }
});

test("interfaceTileBadge formats counts, 99+ cap, dots, and tones", () => {
  assert.deepEqual(interfaceTileBadge("Autorize", null), {
    label: null,
    dot: "",
    tone: null,
    pillClass: "",
    title: "Autorize",
    ariaLabel: "",
  });
  const err = interfaceTileBadge("Autorize", { count: 3, dot: false, tone: "error" });
  assert.equal(err.label, "3");
  assert.equal(err.tone, "error");
  assert.equal(err.pillClass, "variant-filled-error");
  assert.equal(err.title, "Autorize · 3");

  const capped = interfaceTileBadge("Autorize", { count: 150, dot: false, tone: "neutral" });
  assert.equal(capped.label, "99+");
  assert.equal(capped.pillClass, "variant-filled-surface");
  assert.equal(capped.title, "Autorize · 150");

  const dot = interfaceTileBadge("Autorize", { count: 0, dot: true, tone: "warning" });
  assert.equal(dot.label, null);
  assert.equal(dot.dot, "bg-warning-500");
  assert.equal(dot.tone, "warning");
});

test("createInterfaceBadges merges Lua badge events and JS set calls, and clears on disable, uninstall, and project switch", () => {
  const badges = createInterfaceBadges();
  badges.onEvent({ id: "a", event: "notify", payload: { message: "ignored" } });
  badges.onEvent({ id: "a", event: "badge", payload: { count: 3, tone: "error" } });
  badges.set("b", { dot: true, tone: "warning" });
  assert.deepEqual(get(badges), {
    a: { count: 3, dot: false, tone: "error" },
    b: { count: 0, dot: true, tone: "warning" },
  });

  // Canonical {} from Lua clears the badge.
  badges.onEvent({ id: "a", event: "badge", payload: {} });
  assert.deepEqual(get(badges), { b: { count: 0, dot: true, tone: "warning" } });

  // Disabling or uninstalling removes that rig's badge while keeping enabled rigs.
  badges.set("a", { count: 2 });
  badges.prune(new Set(["b"]));
  assert.deepEqual(get(badges), { b: { count: 0, dot: true, tone: "warning" } });

  // Project switch clears all badges.
  badges.clear();
  assert.deepEqual(get(badges), {});
});

test("createInterfaceFocus clears pending focus on disable/uninstall and project switch", () => {
  const focus = createInterfaceFocus();
  focus.deliver("a", "row-1");
  focus.deliver("b", "row-2");
  focus.prune(new Set(["b"]));

  const gotA = [];
  const gotB = [];
  focus.subscribe("a", (v) => gotA.push(v));
  focus.subscribe("b", (v) => gotB.push(v));
  assert.deepEqual([gotA, gotB], [[], ["row-2"]]);

  focus.deliver("c", "row-3");
  focus.clear();
  const gotC = [];
  focus.subscribe("c", (v) => gotC.push(v));
  assert.deepEqual(gotC, []);
});
