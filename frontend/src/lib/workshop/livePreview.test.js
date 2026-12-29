import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createInterfaceHostRegistry } from "../extensions/interface/rehost.js";
import { createPreviewClaimController, resolvePreviewState } from "./livePreview.js";

const validManifest = {
  id: "acme/inspector",
  name: "Inspector",
  clients: {
    "marasi-app": {
      sdk: 1,
      ui: "assets/web/index.html",
      rail: { label: "Inspector", icon: "Eye" },
    },
  },
};

const noUiManifest = {
  id: "acme/lua-only",
  name: "Lua Only",
};

const brokenUiManifest = {
  id: "acme/broken",
  name: "Broken",
  clients: {
    "marasi-app": {
      sdk: 1,
      ui: "../escape.html",
    },
  },
};

function makeRig(overrides = {}) {
  return {
    id: "rig-1",
    name: "Inspector",
    packageId: "acme/inspector",
    status: "enabled",
    manifest: validManifest,
    error: "",
    ...overrides,
  };
}

test("resolvePreviewState handles missing rig, no interface, and invalid interface manifest", () => {
  assert.deepEqual(
    resolvePreviewState({ rig: null, interfacesAllowed: true, visible: true }),
    { kind: "none", claimable: false, ui: null, detail: "", canOpenFullPage: false },
  );

  const noUi = resolvePreviewState({
    rig: makeRig({ manifest: noUiManifest }),
    interfacesAllowed: true,
    visible: true,
  });
  assert.equal(noUi.kind, "no-interface");
  assert.equal(noUi.claimable, false);

  const broken = resolvePreviewState({
    rig: makeRig({ manifest: brokenUiManifest }),
    interfacesAllowed: true,
    visible: true,
  });
  assert.equal(broken.kind, "invalid-interface");
  assert.equal(broken.claimable, false);
  assert.match(broken.detail, /assets\//);
});

test("resolvePreviewState reads manifest.json from sessionFiles when rig.manifest is not yet hydrated", () => {
  const res = resolvePreviewState({
    rig: makeRig({ manifest: undefined, status: "untrusted" }),
    sessionFiles: { "manifest.json": JSON.stringify(validManifest) },
    interfacesAllowed: true,
    visible: true,
  });
  assert.equal(res.kind, "untrusted");
  assert.equal(res.claimable, false);
  assert.equal(res.ui?.ui, "assets/web/index.html");
});

test("resolvePreviewState returns iOS interfaces-off fallback when interfacesAllowed is false", () => {
  const res = resolvePreviewState({
    rig: makeRig(),
    interfacesAllowed: false,
    visible: true,
    occluded: false,
  });
  assert.equal(res.kind, "interfaces-off");
  assert.equal(res.claimable, false);
  assert.equal(res.canOpenFullPage, false);
});

test("resolvePreviewState refuses to claim when rig is untrusted, disabled, or in error", () => {
  for (const status of ["untrusted", "disabled", "error"]) {
    const res = resolvePreviewState({
      rig: makeRig({ status, error: status === "error" ? "syntax error near end" : "" }),
      interfacesAllowed: true,
      visible: true,
      occluded: false,
    });
    assert.equal(res.kind, status);
    assert.equal(res.claimable, false);
    if (status === "error") assert.equal(res.detail, "syntax error near end");
  }
});

test("resolvePreviewState claims only when enabled, allowed, visible, and not occluded", () => {
  const enabledRig = makeRig();
  const interfaces = [{ id: "rig-1" }];

  const live = resolvePreviewState({
    rig: enabledRig,
    interfacesAllowed: true,
    extensionInterfaces: interfaces,
    visible: true,
    occluded: false,
  });
  assert.equal(live.kind, "ready");
  assert.equal(live.claimable, true);
  assert.equal(live.canOpenFullPage, true);

  const hiddenTab = resolvePreviewState({
    rig: enabledRig,
    interfacesAllowed: true,
    extensionInterfaces: interfaces,
    visible: false,
    occluded: false,
  });
  assert.equal(hiddenTab.kind, "ready");
  assert.equal(hiddenTab.claimable, false);

  const covered = resolvePreviewState({
    rig: enabledRig,
    interfacesAllowed: true,
    extensionInterfaces: interfaces,
    visible: true,
    occluded: true,
  });
  assert.equal(covered.kind, "ready");
  assert.equal(covered.claimable, false);
});

test("createPreviewClaimController claims, avoids redundant re-claims, switches rigs, and releases on hide/occlusion/destroy", () => {
  const registry = createInterfaceHostRegistry();
  const changes = [];
  registry.subscribe((value) => changes.push(value ? { id: value.id, el: value.element } : null));

  const controller = createPreviewClaimController(registry);
  const slotA = { tag: "slot-a" };
  const slotB = { tag: "slot-b" };

  // Initially not claimable -> no claim.
  controller.sync({ rigId: "rig-1", element: slotA, claimable: false });
  assert.equal(get(registry), null);

  // Becomes visible & ready -> claims slotA.
  controller.sync({ rigId: "rig-1", element: slotA, claimable: true });
  assert.equal(get(registry)?.id, "rig-1");
  assert.equal(get(registry)?.element, slotA);
  const countAfterClaim = changes.length;

  // Identical sync is a no-op (no unnecessary re-claim churn).
  controller.sync({ rigId: "rig-1", element: slotA, claimable: true });
  assert.equal(changes.length, countAfterClaim);

  // Switching rigs atomically hands off without leaving stale rig claimed.
  controller.sync({ rigId: "rig-2", element: slotA, claimable: true });
  assert.equal(get(registry)?.id, "rig-2");

  // Re-binding slot element updates claim.
  controller.sync({ rigId: "rig-2", element: slotB, claimable: true });
  assert.equal(get(registry)?.element, slotB);

  // Switching tabs / opening modal / mobile dock -> releases immediately.
  controller.sync({ rigId: "rig-2", element: slotB, claimable: false });
  assert.equal(get(registry), null);

  // Re-claiming then destroying (leaving Workshop) releases cleanly.
  controller.sync({ rigId: "rig-2", element: slotB, claimable: true });
  assert.equal(get(registry)?.id, "rig-2");
  controller.destroy();
  assert.equal(get(registry), null);
});
