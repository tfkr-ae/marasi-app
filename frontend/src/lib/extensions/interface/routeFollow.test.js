import { test } from "node:test";
import assert from "node:assert/strict";
import { INTERFACES_OFF } from "../extensionText.js";
import { createInterfaceRouteResolver, isConnectionLoading, routeContextKey } from "./routeFollow.js";

const rig = (id, overrides = {}) => ({
  id,
  packageId: "tfkr/autorize",
  name: "Autorize",
  status: "enabled",
  digest: "sha256:aaa",
  ...overrides,
});

const uiManifest = (id, { digest = "sha256:aaa", clients = { "marasi-app": { ui: "assets/index.html", sdk: 1 } } } = {}) => ({
  id,
  digest,
  manifest: { id: "tfkr/autorize", name: "Autorize", clients },
});

const connected = (overrides = {}) => ({ phase: "connected", switching: false, loaded: true, ...overrides });

test("isConnectionLoading is true while switching, starting, connecting, or loading a connected session", () => {
  assert.equal(isConnectionLoading({ phase: "starting", switching: true, loaded: false }), true);
  assert.equal(isConnectionLoading({ phase: "connecting", switching: true, loaded: false }), true);
  assert.equal(isConnectionLoading({ phase: "connected", switching: false, loaded: false }), true);
  assert.equal(isConnectionLoading({ phase: "connected", switching: true, loaded: true }), true);
  assert.equal(isConnectionLoading({ phase: "connected", switching: false, loaded: true }), false);
  assert.equal(isConnectionLoading({ phase: "reconnecting", switching: false, loaded: true }), false);
  assert.equal(isConnectionLoading({ phase: "stopped", switching: false, loaded: true }), false);
  assert.equal(isConnectionLoading({ phase: "project-changed", switching: false, loaded: true }), false);
  assert.equal(isConnectionLoading({ phase: "failed", switching: false, loaded: false }), false);
});

test("same installation UUID across a connection switch stays on its path without flashing Rig is gone", () => {
  const resolver = createInterfaceRouteResolver();
  const rigA = rig("uuid-a");
  const manifestA = uiManifest("uuid-a");

  // Connected on A.
  let out = resolver.resolve({
    path: "/extension/uuid-a",
    connection: connected(),
    loaded: true,
    installed: [rigA],
    manifests: [manifestA],
    context: routeContextKey({ session: 1, pagesKey: 0, project: { path: "/a", token: "t1" } }),
  });
  assert.deepEqual({ redirectTo: out.redirectTo, missing: out.missing, loading: out.loading }, { redirectTo: null, missing: "", loading: false });

  // Switching to B: switching=true, then cleared stores, then connected/loading.
  for (const state of [
    { connection: { phase: "connecting", switching: true, loaded: false }, loaded: true, installed: [rigA] },
    { connection: { phase: "connecting", switching: true, loaded: false }, loaded: false, installed: [] },
    { connection: { phase: "connected", switching: false, loaded: false }, loaded: true, installed: [rigA] },
  ]) {
    out = resolver.resolve({
      path: "/extension/uuid-a",
      manifests: [],
      context: routeContextKey({ session: 2, pagesKey: 0, project: { path: "/b", token: "t2" } }),
      ...state,
    });
    assert.deepEqual({ redirectTo: out.redirectTo, missing: out.missing, loading: out.loading }, { redirectTo: null, missing: "", loading: true });
  }

  // Connection B finished loading with the same UUID.
  out = resolver.resolve({
    path: "/extension/uuid-a",
    connection: connected(),
    loaded: true,
    installed: [rigA],
    manifests: [manifestA],
    context: routeContextKey({ session: 2, pagesKey: 1, project: { path: "/b", token: "t2" } }),
  });
  assert.equal(out.ext?.id, "uuid-a");
  assert.equal(out.redirectTo, null);
  assert.equal(out.missing, "");
  assert.equal(out.loading, false);
});

test("different installation UUID for the same packageId redirects cleanly without flashing Rig is gone and switches back", () => {
  const resolver = createInterfaceRouteResolver();
  const rigA = rig("uuid-a");
  const rigB = rig("uuid-b");
  const ctxA = routeContextKey({ session: 1, pagesKey: 0, project: { path: "/a", token: "t1" } });
  const ctxB = routeContextKey({ session: 2, pagesKey: 1, project: { path: "/b", token: "t2" } });
  const ctxA2 = routeContextKey({ session: 3, pagesKey: 2, project: { path: "/a", token: "t3" } });

  // Open on Connection A.
  let out = resolver.resolve({
    path: "/extension/uuid-a",
    connection: connected(),
    loaded: true,
    installed: [rigA],
    manifests: [uiManifest("uuid-a")],
    context: ctxA,
  });
  assert.equal(out.missing, "");
  assert.equal(out.redirectTo, null);

  // Mid-switch: never flashes "Rig is gone".
  out = resolver.resolve({
    path: "/extension/uuid-a",
    connection: { phase: "connecting", switching: true, loaded: false },
    loaded: false,
    installed: [],
    manifests: [],
    context: routeContextKey({ session: 2, pagesKey: 0, project: null }),
  });
  assert.equal(out.loading, true);
  assert.equal(out.missing, "");
  assert.equal(out.redirectTo, null);

  // Connection B finishes loading with uuid-b for tfkr/autorize.
  out = resolver.resolve({
    path: "/extension/uuid-a",
    connection: connected(),
    loaded: true,
    installed: [rigB],
    manifests: [],
    context: ctxB,
  });
  assert.equal(out.redirectTo, "/extension/uuid-b");
  assert.equal(out.missing, "");

  // Another reactive tick while goto("/extension/uuid-b") is still in flight does not flash "Rig is gone".
  out = resolver.resolve({
    path: "/extension/uuid-a",
    connection: connected(),
    loaded: true,
    installed: [rigB],
    manifests: [uiManifest("uuid-b")],
    context: ctxB,
  });
  assert.equal(out.redirectTo, "/extension/uuid-b");
  assert.equal(out.missing, "");

  // Navigation lands on /extension/uuid-b.
  out = resolver.resolve({
    path: "/extension/uuid-b",
    connection: connected(),
    loaded: true,
    installed: [rigB],
    manifests: [uiManifest("uuid-b")],
    context: ctxB,
  });
  assert.equal(out.ext?.id, "uuid-b");
  assert.equal(out.redirectTo, null);
  assert.equal(out.missing, "");

  // Switch back to Connection A: redirects back to /extension/uuid-a.
  out = resolver.resolve({
    path: "/extension/uuid-b",
    connection: connected(),
    loaded: true,
    installed: [rigA],
    manifests: [uiManifest("uuid-a")],
    context: ctxA2,
  });
  assert.equal(out.redirectTo, "/extension/uuid-a");
  assert.equal(out.missing, "");
});

test("fast switch back while a redirect to B is still settling still tracks packageId", () => {
  const resolver = createInterfaceRouteResolver();
  const rigA = rig("uuid-a");
  const rigB = rig("uuid-b");

  resolver.resolve({
    path: "/extension/uuid-a",
    connection: connected(),
    loaded: true,
    installed: [rigA],
    manifests: [uiManifest("uuid-a")],
    context: routeContextKey({ session: 1, pagesKey: 0, project: { path: "/a", token: "t1" } }),
  });

  // B loads and issues redirect to uuid-b.
  let out = resolver.resolve({
    path: "/extension/uuid-a",
    connection: connected(),
    loaded: true,
    installed: [rigB],
    manifests: [],
    context: routeContextKey({ session: 2, pagesKey: 1, project: { path: "/b", token: "t2" } }),
  });
  assert.equal(out.redirectTo, "/extension/uuid-b");

  // User starts switching back to A right as goto("/extension/uuid-b") lands.
  out = resolver.resolve({
    path: "/extension/uuid-b",
    connection: { phase: "connecting", switching: true, loaded: false },
    loaded: false,
    installed: [],
    manifests: [],
    context: routeContextKey({ session: 3, pagesKey: 1, project: null }),
  });
  assert.equal(out.loading, true);
  assert.equal(out.missing, "");

  // A loads: uuid-b isn't on A, but packageId was preserved so it redirects back to uuid-a.
  out = resolver.resolve({
    path: "/extension/uuid-b",
    connection: connected(),
    loaded: true,
    installed: [rigA],
    manifests: [uiManifest("uuid-a")],
    context: routeContextKey({ session: 3, pagesKey: 2, project: { path: "/a", token: "t3" } }),
  });
  assert.equal(out.redirectTo, "/extension/uuid-a");
  assert.equal(out.missing, "");
});

test("disabled, untrusted, error, and no-interface rigs on the new connection show honest status", () => {
  const resolver = createInterfaceRouteResolver();
  const rigA = rig("uuid-a");

  resolver.resolve({
    path: "/extension/uuid-a",
    connection: connected(),
    loaded: true,
    installed: [rigA],
    manifests: [uiManifest("uuid-a")],
    context: routeContextKey({ session: 1, pagesKey: 0, project: { path: "/a", token: "t1" } }),
  });

  // Disabled on B -> redirects to uuid-b, then shows "Autorize: Off".
  const disabledB = rig("uuid-b", { status: "disabled" });
  const ctxB = routeContextKey({ session: 2, pagesKey: 1, project: { path: "/b", token: "t2" } });
  let out = resolver.resolve({ path: "/extension/uuid-a", connection: connected(), loaded: true, installed: [disabledB], manifests: [], context: ctxB });
  assert.equal(out.redirectTo, "/extension/uuid-b");
  assert.equal(out.missing, "");

  out = resolver.resolve({ path: "/extension/uuid-b", connection: connected(), loaded: true, installed: [disabledB], manifests: [], context: ctxB });
  assert.equal(out.redirectTo, null);
  assert.equal(out.missing, "Autorize: Off");

  // Untrusted and error statuses.
  out = resolver.resolve({ path: "/extension/uuid-b", connection: connected(), loaded: true, installed: [rig("uuid-b", { status: "untrusted" })], manifests: [], context: ctxB });
  assert.equal(out.missing, "Autorize: Needs approval");

  out = resolver.resolve({ path: "/extension/uuid-b", connection: connected(), loaded: true, installed: [rig("uuid-b", { status: "error" })], manifests: [], context: ctxB });
  assert.equal(out.missing, "Autorize: Error");

  // Enabled on B, manifest still loading -> no missing message yet; once loaded with no UI -> "Autorize: No interface".
  const enabledB = rig("uuid-b");
  out = resolver.resolve({ path: "/extension/uuid-b", connection: connected(), loaded: true, installed: [enabledB], manifests: [], context: ctxB });
  assert.equal(out.missing, "");

  out = resolver.resolve({
    path: "/extension/uuid-b",
    connection: connected(),
    loaded: true,
    installed: [enabledB],
    manifests: [uiManifest("uuid-b", { clients: {} })],
    context: ctxB,
  });
  assert.equal(out.missing, "Autorize: No interface");

  // Incompatible SDK version reports the manifest problem.
  out = resolver.resolve({
    path: "/extension/uuid-b",
    connection: connected(),
    loaded: true,
    installed: [enabledB],
    manifests: [uiManifest("uuid-b", { clients: { "marasi-app": { ui: "assets/index.html", sdk: 9 } } })],
    context: ctxB,
  });
  assert.equal(out.missing, "Autorize: Needs a newer Marasi App");
});

test("absent rig shows Rig is gone once loaded, ignores later installs in the same project, and recovers on a later switch", () => {
  const resolver = createInterfaceRouteResolver();
  const rigA = rig("uuid-a");
  const rigC = rig("uuid-c");
  const ctxA = routeContextKey({ session: 1, pagesKey: 0, project: { path: "/a", token: "t1" } });
  const ctxB = routeContextKey({ session: 2, pagesKey: 1, project: { path: "/b", token: "t2" } });
  const ctxC = routeContextKey({ session: 3, pagesKey: 2, project: { path: "/c", token: "t3" } });

  resolver.resolve({ path: "/extension/uuid-a", connection: connected(), loaded: true, installed: [rigA], manifests: [uiManifest("uuid-a")], context: ctxA });

  // While B fails or hasn't loaded yet, no false "Rig is gone".
  let out = resolver.resolve({
    path: "/extension/uuid-a",
    connection: { phase: "failed", switching: false, loaded: false },
    loaded: false,
    installed: [],
    manifests: [],
    context: ctxB,
  });
  assert.equal(out.missing, "");
  assert.equal(out.redirectTo, null);

  // B loads without tfkr/autorize -> honest "Rig is gone".
  out = resolver.resolve({ path: "/extension/uuid-a", connection: connected(), loaded: true, installed: [], manifests: [], context: ctxB });
  assert.equal(out.missing, "Rig is gone");
  assert.equal(out.redirectTo, null);

  // An unrelated later install of tfkr/autorize in the same already-settled project B does not hijack the page.
  out = resolver.resolve({ path: "/extension/uuid-a", connection: connected(), loaded: true, installed: [rig("uuid-b-late")], manifests: [], context: ctxB });
  assert.equal(out.missing, "Rig is gone");
  assert.equal(out.redirectTo, null);

  // Switching to Connection C (which has tfkr/autorize) still recovers cleanly.
  out = resolver.resolve({ path: "/extension/uuid-a", connection: connected(), loaded: true, installed: [rigC], manifests: [uiManifest("uuid-c")], context: ctxC });
  assert.equal(out.redirectTo, "/extension/uuid-c");
  assert.equal(out.missing, "");
});

test("leaving rig pages clears remembered package and unknown routes never bounce to an earlier rig", () => {
  const resolver = createInterfaceRouteResolver();
  const rigA = rig("uuid-a");
  const ctxA = routeContextKey({ session: 1, pagesKey: 0, project: { path: "/a", token: "t1" } });
  const ctxB = routeContextKey({ session: 2, pagesKey: 1, project: { path: "/b", token: "t2" } });

  resolver.resolve({ path: "/extension/uuid-a", connection: connected(), loaded: true, installed: [rigA], manifests: [uiManifest("uuid-a")], context: ctxA });

  // Clicking a different unknown rig id does not redirect back to rigA.
  let out = resolver.resolve({ path: "/extension/uuid-unknown", connection: connected(), loaded: true, installed: [rigA], manifests: [uiManifest("uuid-a")], context: ctxA });
  assert.equal(out.redirectTo, null);
  assert.equal(out.missing, "Rig is gone");

  // Navigating to /ledger clears remembered state even across a subsequent connection switch.
  resolver.resolve({ path: "/extension/uuid-a", connection: connected(), loaded: true, installed: [rigA], manifests: [uiManifest("uuid-a")], context: ctxA });
  out = resolver.resolve({ path: "/ledger", connection: connected(), loaded: true, installed: [rigA], manifests: [uiManifest("uuid-a")], context: ctxA });
  assert.equal(out.id, null);
  assert.equal(out.missing, "");
  assert.equal(out.redirectTo, null);

  out = resolver.resolve({ path: "/extension/uuid-a", connection: connected(), loaded: true, installed: [rig("uuid-b")], manifests: [], context: ctxB });
  assert.equal(out.redirectTo, null);
  assert.equal(out.missing, "Rig is gone");
});

test("interfaces off returns INTERFACES_OFF and never redirects", () => {
  const resolver = createInterfaceRouteResolver();
  const ctxA = routeContextKey({ session: 1, pagesKey: 0, project: { path: "/a", token: "t1" } });
  const ctxB = routeContextKey({ session: 2, pagesKey: 1, project: { path: "/b", token: "t2" } });

  resolver.resolve({ path: "/extension/uuid-a", allowed: true, connection: connected(), loaded: true, installed: [rig("uuid-a")], manifests: [uiManifest("uuid-a")], context: ctxA });
  const out = resolver.resolve({ path: "/extension/uuid-a", allowed: false, connection: connected(), loaded: true, installed: [rig("uuid-b")], manifests: [], context: ctxB });
  assert.equal(out.redirectTo, null);
  assert.equal(out.missing, INTERFACES_OFF);
});
