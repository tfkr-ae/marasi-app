import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { timed } from "../testTime.js";
import { createToolDocumentsApi } from "../../stores/toolDocumentsApi.js";
import { createToolDocuments, drawingKind, recipeKind } from "./toolDocuments.js";
import {
  createFakeDocumentStore,
  DRAWING_SERVICE_KIND,
  RECIPE_SERVICE_KIND,
} from "./fakeDocumentStore.js";

const flushMicrotasks = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

function wireEvents(client, documents) {
  const offs = [
    client.on("document.created", documents.onDocumentCreated),
    client.on("document.updated", documents.onDocumentUpdated),
    client.on("document.deleted", documents.onDocumentDeleted),
  ];
  return () => {
    for (const off of offs) off();
  };
}

function connectClient(marasi, { onRemoteDeleted } = {}) {
  const client = marasi.connect();
  const api = createToolDocumentsApi(client);
  const documents = createToolDocuments(
    { drawing: drawingKind, recipe: recipeKind },
    { api, onRemoteDeleted },
  );
  const stopEvents = wireEvents(client, documents);
  return {
    client,
    api,
    documents,
    drawings: documents.kind("drawing"),
    recipes: documents.kind("recipe"),
    stopEvents,
  };
}

function setupTwoClients(options = {}) {
  const marasi = createFakeDocumentStore(options);
  const deletedA = [];
  const deletedB = [];
  const a = connectClient(marasi, { onRemoteDeleted: (info) => deletedA.push(info) });
  const b = connectClient(marasi, { onRemoteDeleted: (info) => deletedB.push(info) });
  return { marasi, a, b, deletedA, deletedB };
}

test("remote document.created inserts in created_at order, ignores rig/other events, and replaces an untouched sole blank tab", async () => {
  const { marasi, a, b } = setupTwoClients();
  await Promise.all([a.documents.load(), b.documents.load()]);

  // Both start with an untouched sole blank tab.
  assert.equal(get(b.drawings).items.length, 1);
  assert.equal(get(b.drawings).items[0].persisted, false);

  // Client A edits and flushes a drawing -> Client B receives document.created
  // and replaces its untouched sole blank tab with the new remote drawing.
  const localA = a.drawings.current().id;
  a.drawings.change(localA, {
    scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: {} },
  });
  await a.drawings.flush(localA);
  const firstRemoteId = a.drawings.current().id;

  const bAfterFirst = get(b.drawings);
  assert.deepEqual(
    bAfterFirst.items.map((d) => d.id),
    [firstRemoteId],
    "untouched sole blank tab replaced by first remote document",
  );
  assert.equal(bAfterFirst.openId, firstRemoteId);
  assert.equal(bAfterFirst.items[0].persisted, true);
  assert.equal(bAfterFirst.items[0].loaded, false);

  // Unrelated owner or unknown kind events are ignored.
  b.client.emit("document.created", {
    id: "rig-doc-1",
    owner_type: "rig",
    owner_id: "some-rig",
    kind: DRAWING_SERVICE_KIND,
    name: "Rig doc",
    revision: 1,
    created_at: "2026-12-30T08:00:00.000Z",
    updated_at: "2026-12-30T08:00:00.000Z",
  });
  b.client.emit("document.created", {
    id: "other-kind-1",
    owner_type: "client",
    owner_id: "marasi-app",
    kind: "marasi-app.unknown",
    name: "Other",
    revision: 1,
    created_at: "2026-12-30T08:00:00.000Z",
    updated_at: "2026-12-30T08:00:00.000Z",
  });
  assert.deepEqual(
    get(b.drawings).items.map((d) => d.id),
    [firstRemoteId],
  );

  // An earlier created_at remote document inserts in ascending created_at order
  // without changing B's openId.
  const earlier = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Earlier",
    body: { scene: { elements: [], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T08:30:00.000Z",
    updated_at: "2026-12-30T08:30:00.000Z",
  });
  b.client.emit("document.created", {
    id: earlier.id,
    owner_type: "client",
    owner_id: "marasi-app",
    kind: DRAWING_SERVICE_KIND,
    name: earlier.name,
    revision: earlier.revision,
    created_at: earlier.created_at,
    updated_at: earlier.updated_at,
  });

  const bAfterSecond = get(b.drawings);
  assert.deepEqual(
    bAfterSecond.items.map((d) => d.id),
    [earlier.id, firstRemoteId],
    "inserted in created_at ascending order",
  );
  assert.equal(bAfterSecond.openId, firstRemoteId, "existing openId is preserved");
});

timed("remote document.created does not clobber a sole blank tab that already has local edits", async () => {
  const { a, b } = setupTwoClients();
  await Promise.all([a.documents.load(), b.documents.load()]);

  // Client B starts editing its local blank drawing (not yet persisted; debounce hasn't fired).
  const localB = b.drawings.current().id;
  b.drawings.change(localB, {
    scene: { elements: [{ id: "local-draft", type: "text", isDeleted: false }], appState: {} },
  });

  // Client A creates and flushes a drawing while B has unsaved local edits on its sole blank tab.
  const localA = a.drawings.current().id;
  a.drawings.change(localA, {
    scene: { elements: [{ id: "remote-shape", type: "rectangle", isDeleted: false }], appState: {} },
  });
  await a.drawings.flush(localA);
  const remoteId = a.drawings.current().id;

  const stateB = get(b.drawings);
  assert.equal(stateB.items.length, 2, "local dirty blank tab is kept alongside remote doc");
  assert.equal(stateB.openId, localB, "user's active local draft stays open");
  assert.equal(stateB.items[0].id, remoteId, "persisted doc sits before unsaved local draft");
  assert.equal(stateB.items[1].id, localB);
  assert.deepEqual(
    stateB.items[1].scene.elements.map((e) => e.id),
    ["local-draft"],
  );
});

test("document.* events are ignored when in 404 in-memory fallback mode", async () => {
  const marasi = createFakeDocumentStore({ notFound: true });
  const a = connectClient(marasi);
  await a.documents.load();
  assert.equal(get(a.documents.mode), "memory");

  a.client.emit("document.created", {
    id: "ghost-1",
    owner_type: "client",
    owner_id: "marasi-app",
    kind: DRAWING_SERVICE_KIND,
    name: "Ghost",
    revision: 1,
    created_at: "2026-12-30T10:00:00.000Z",
    updated_at: "2026-12-30T10:00:00.000Z",
  });
  assert.deepEqual(
    get(a.drawings).items.map((d) => d.name),
    ["Drawing 1"],
  );
});

test("own POST, PUT, rename, duplicate, and DELETE echoes are suppressed whether SSE arrives before or after HTTP", async () => {
  const { marasi, a, deletedA } = setupTwoClients();
  await a.documents.load();

  // 1. POST (fakeDocumentStore emits document.created BEFORE HTTP resolves).
  const localId = a.drawings.current().id;
  const stableKey = a.drawings.current().clientKey;
  a.drawings.change(localId, {
    scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: {} },
  });
  await a.drawings.flush(localId);
  const docId = a.drawings.current().id;
  assert.equal(get(a.drawings).items.length, 1, "no duplicate tab from own POST echo");
  assert.equal(a.drawings.current().clientKey, stableKey);
  assert.equal(a.drawings.current().remoteVersion, 0);

  // Delayed duplicate SSE echo arriving AFTER HTTP resolved.
  const serverDoc = marasi.docs.get(docId);
  a.client.emit("document.created", {
    id: serverDoc.id,
    owner_type: "client",
    owner_id: "marasi-app",
    kind: DRAWING_SERVICE_KIND,
    name: serverDoc.name,
    revision: serverDoc.revision,
    created_at: serverDoc.created_at,
    updated_at: serverDoc.updated_at,
  });
  assert.equal(get(a.drawings).items.length, 1);

  // 2. PUT (SSE arrives before HTTP resolves) + delayed echo after HTTP resolves.
  const getsBeforePut = a.client.calls.filter((c) => c.method === "GET" && c.path.endsWith(`/${docId}`)).length;
  a.drawings.change(docId, {
    scene: {
      elements: [
        { id: "e1", type: "rectangle", isDeleted: false },
        { id: "e2", type: "ellipse", isDeleted: false },
      ],
      appState: {},
    },
  });
  await a.drawings.flush(docId);
  assert.equal(a.drawings.current().revision, 2);
  assert.equal(a.drawings.current().remoteVersion, 0, "own PUT echo does not bump remoteVersion");
  assert.equal(
    a.client.calls.filter((c) => c.method === "GET" && c.path.endsWith(`/${docId}`)).length,
    getsBeforePut,
    "own PUT echo triggers no redundant GET",
  );

  // Delayed document.updated echo for rev 2 arriving after HTTP resolved.
  a.client.emit("document.updated", {
    id: docId,
    owner_type: "client",
    owner_id: "marasi-app",
    kind: DRAWING_SERVICE_KIND,
    name: serverDoc.name,
    revision: 2,
    created_at: serverDoc.created_at,
    updated_at: marasi.docs.get(docId).updated_at,
  });
  assert.equal(a.drawings.current().remoteVersion, 0);
  assert.equal(
    a.client.calls.filter((c) => c.method === "GET" && c.path.endsWith(`/${docId}`)).length,
    getsBeforePut,
  );

  // 3. Clean rename via POST /rename.
  await a.drawings.rename(docId, "Auth Architecture");
  assert.equal(a.drawings.current().revision, 3);
  assert.equal(a.drawings.current().remoteVersion, 0, "own rename echo does not bump remoteVersion");
  assert.equal(
    a.client.calls.filter((c) => c.method === "GET" && c.path.endsWith(`/${docId}`)).length,
    getsBeforePut,
    "own rename echo triggers no GET",
  );

  // 4. Duplicate (own POST).
  const copy = await a.drawings.duplicate(docId);
  assert.equal(get(a.drawings).items.length, 2, "own duplicate echo does not create a third tab");

  // 5. Own DELETE suppresses both immediate and delayed document.deleted echoes (no toast).
  await a.drawings.remove(copy.id);
  assert.equal(deletedA.length, 0, "own DELETE does not trigger remote-deleted toast");
  a.client.emit("document.deleted", {
    id: copy.id,
    owner_type: "client",
    owner_id: "marasi-app",
    kind: DRAWING_SERVICE_KIND,
  });
  assert.equal(deletedA.length, 0, "delayed own DELETE echo does not toast");
});

test("concurrent remote document.created arriving while local POST is in flight is preserved without duplicating local POST", async () => {
  const { marasi, a, b } = setupTwoClients();
  await Promise.all([a.documents.load(), b.documents.load()]);

  const localA = a.drawings.current().id;
  const gate = marasi.holdNextWrite();
  a.drawings.change(localA, {
    scene: { elements: [{ id: "from-a", type: "rectangle", isDeleted: false }], appState: {} },
  });
  const flushA = a.drawings.flush(localA);
  await gate.entered;

  // While A's POST is paused in flight, Client B creates another drawing.
  const localB = b.drawings.current().id;
  b.drawings.change(localB, {
    scene: { elements: [{ id: "from-b", type: "ellipse", isDeleted: false }], appState: {} },
  });
  await b.drawings.flush(localB);
  const bId = b.drawings.current().id;

  // Release A's POST.
  gate.release();
  await flushA;
  const aId = a.drawings.current().id;

  assert.equal(get(a.drawings).items.length, 2, "client A has both its own doc and B's concurrent doc");
  assert.deepEqual(
    new Set(get(a.drawings).items.map((d) => d.id)),
    new Set([aId, bId]),
  );
  assert.equal(get(a.drawings).openId, aId);
});

test("remote document.updated updates metadata for unloaded tabs, marks loaded background tabs stale, reloads clean open tabs in place, and preserves dirty drafts", async () => {
  const { marasi, a, b } = setupTwoClients();
  const unloaded = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Unloaded",
    body: { scene: { elements: [{ id: "u1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });
  const background = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Background",
    body: { scene: { elements: [{ id: "b1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:05:00.000Z",
  });
  const openDoc = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Open",
    body: { scene: { elements: [{ id: "o1", isDeleted: false }], appState: { viewBackgroundColor: "#ffffff" } }, files: {}, attached: {} },
    created_at: "2026-12-30T09:10:00.000Z",
    updated_at: "2026-12-30T09:20:00.000Z",
  });
  const dirtyDoc = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Dirty Recipe",
    body: { operations: [], inputs: ["original"], sources: [], attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });

  await Promise.all([a.documents.load(), b.documents.load()]);

  // On Client B: load `background` and `openDoc` (keep `openDoc` open and set a local viewport); leave `unloaded` unloaded.
  await b.drawings.ensureLoaded(background.id);
  await b.drawings.open(openDoc.id);
  const openKeyB = b.drawings.current().clientKey;
  b.drawings.setViewport(openDoc.id, { scrollX: -240, scrollY: 85, zoom: { value: 1.75 } });

  // Also load `dirtyDoc` on Client B and make an unsaved local edit (do not flush).
  await b.recipes.ensureLoaded(dirtyDoc.id);
  b.recipes.change(dirtyDoc.id, { operations: [{ op: "To Hex", args: [] }], inputs: ["local edit"] });

  const bGetsBefore = b.client.calls.filter((c) => c.method === "GET").length;

  // 1. Client A renames `unloaded` -> Client B updates metadata only (no GET).
  await a.drawings.rename(unloaded.id, "Unloaded Renamed");
  const unloadedB = get(b.drawings).items.find((d) => d.id === unloaded.id);
  assert.equal(unloadedB.name, "Unloaded Renamed");
  assert.equal(unloadedB.revision, 2);
  assert.equal(unloadedB.loaded, false);
  assert.equal(b.client.calls.filter((c) => c.method === "GET").length, bGetsBefore, "no GET for unloaded tab");

  // 2. Client A edits `background` -> Client B updates metadata and marks it stale (`loaded: false`, no GET yet).
  await a.drawings.ensureLoaded(background.id);
  a.drawings.change(background.id, {
    scene: { elements: [{ id: "b1", isDeleted: false }, { id: "b2", isDeleted: false }], appState: {} },
  });
  await a.drawings.flush(background.id);
  const backgroundB = get(b.drawings).items.find((d) => d.id === background.id);
  assert.equal(backgroundB.revision, 2);
  assert.equal(backgroundB.loaded, false, "loaded background tab marked stale");
  assert.equal(b.client.calls.filter((c) => c.method === "GET").length, bGetsBefore, "background tab waits until opened");

  // Opening the stale background tab fetches the fresh body.
  await b.drawings.open(background.id);
  assert.deepEqual(
    b.drawings.current().scene.elements.map((e) => e.id),
    ["b1", "b2"],
  );

  // Switch Client B back to `openDoc`.
  await b.drawings.open(openDoc.id);
  assert.equal(b.drawings.current().remoteVersion, 0);

  // 3. Client A updates `openDoc` -> Client B fetches body live, bumps remoteVersion, keeps clientKey and local viewport.
  await a.drawings.ensureLoaded(openDoc.id);
  a.drawings.change(openDoc.id, {
    scene: {
      elements: [
        { id: "o1", isDeleted: false },
        { id: "o2", type: "text", isDeleted: false },
      ],
      appState: { viewBackgroundColor: "#eeeeee" },
    },
  });
  await a.drawings.flush(openDoc.id);

  // Wait for Client B's async GET to complete.
  await flushMicrotasks();
  const openB = b.drawings.current();
  assert.equal(openB.id, openDoc.id);
  assert.equal(openB.clientKey, openKeyB, "clientKey preserved (no remount)");
  assert.equal(openB.revision, 2);
  assert.equal(openB.remoteVersion, 1, "remoteVersion bumped for in-place view update");
  assert.deepEqual(openB.scene.elements.map((e) => e.id), ["o1", "o2"]);
  assert.equal(openB.scene.appState.viewBackgroundColor, "#eeeeee");
  assert.deepEqual(
    b.drawings.viewport(openDoc.id),
    { scrollX: -240, scrollY: 85, zoom: { value: 1.75 } },
    "local viewport preserved across remote update",
  );

  // 4. Client A updates `dirtyDoc` -> Client B preserves its dirty local edits untouched.
  await a.recipes.ensureLoaded(dirtyDoc.id);
  a.recipes.change(dirtyDoc.id, { operations: [], inputs: ["remote edit"] });
  await a.recipes.flush(dirtyDoc.id);
  await flushMicrotasks();

  const dirtyB = b.recipes.current();
  assert.equal(dirtyB.dirty, true);
  assert.deepEqual(dirtyB.inputs, ["local edit"], "dirty local edits are never overwritten");
  assert.deepEqual(dirtyB.operations, [{ op: "To Hex", args: [] }]);
  assert.equal(dirtyB.revision, 1, "base revision kept for If-Match conflict detection");
});

test("remote document.deleted removes a clean tab, selects neighbor or fresh blank tab, notifies toast, and preserves dirty drafts", async () => {
  const { marasi, a, b, deletedB } = setupTwoClients();
  const first = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "First",
    body: { scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });
  const second = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Second",
    body: { scene: { elements: [{ id: "e2", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:10:00.000Z",
  });
  const dirtyRecipe = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Active Draft",
    body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });

  await Promise.all([a.documents.load(), b.documents.load()]);
  assert.equal(b.drawings.current().id, second.id);

  // Client A deletes the currently open clean drawing on Client B -> moves focus to neighbor and toasts with wasOpen: true.
  await a.drawings.remove(second.id);
  assert.deepEqual(
    get(b.drawings).items.map((d) => d.id),
    [first.id],
  );
  assert.equal(get(b.drawings).openId, first.id, "moved focus to adjacent tab");
  assert.equal(deletedB.length, 1);
  assert.equal(deletedB[0].name, "Second");
  assert.equal(deletedB[0].wasOpen, true, "open remote delete sets wasOpen: true");
  assert.equal(deletedB[0].message, "Second was deleted on another client");

  // Client A creates and deletes a background drawing that Client B never opened -> wasOpen: false.
  const bgLocal = a.drawings.create();
  await a.drawings.rename(bgLocal.id, "Background");
  const bgId = a.drawings.current().id;
  assert.equal(get(b.drawings).openId, first.id, "background doc stays unopened on B");
  await a.drawings.remove(bgId);
  assert.equal(deletedB.length, 2);
  assert.equal(deletedB[1].name, "Background");
  assert.equal(deletedB[1].wasOpen, false, "background remote delete sets wasOpen: false");

  // Client A deletes the last remaining clean drawing -> Client B opens a fresh unsaved blank tab and toasts.
  await a.drawings.remove(first.id);
  const afterLast = get(b.drawings);
  assert.equal(afterLast.items.length, 1);
  assert.equal(afterLast.items[0].persisted, false, "fresh local blank tab created");
  assert.equal(afterLast.openId, afterLast.items[0].id);
  assert.equal(deletedB.length, 3);
  assert.equal(deletedB[2].wasOpen, true);
  assert.equal(deletedB[2].message, "First was deleted on another client");

  // Client B has unsaved local edits on `dirtyRecipe`; Client A deletes it -> B preserves its local draft.
  await b.recipes.ensureLoaded(dirtyRecipe.id);
  b.recipes.change(dirtyRecipe.id, { operations: [{ op: "To Base64", args: [] }], inputs: ["unsaved"] });
  await a.recipes.remove(dirtyRecipe.id);

  const bRecipeState = get(b.recipes);
  assert.equal(bRecipeState.items.length, 1);
  assert.equal(bRecipeState.items[0].id, dirtyRecipe.id, "dirty draft preserved after remote delete");
  assert.deepEqual(bRecipeState.items[0].inputs, ["unsaved"]);
  assert.equal(deletedB.length, 3, "dirty draft does not show the clean-deleted toast");
});

test("resync reconciles in place after missed events without remounting or losing viewports, dirty edits, or local-only drafts", async () => {
  const { marasi, a } = setupTwoClients();
  const unchanged = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Unchanged",
    body: { scene: { elements: [{ id: "u1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });
  const bgAdvanced = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Bg Advanced",
    body: { scene: { elements: [{ id: "bg1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:05:00.000Z",
  });
  const vanishedClean = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Vanished Clean",
    body: { scene: { elements: [{ id: "v1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:10:00.000Z",
    updated_at: "2026-12-30T09:10:00.000Z",
  });
  const openAdvanced = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Open Advanced",
    body: { scene: { elements: [{ id: "op1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:15:00.000Z",
    updated_at: "2026-12-30T09:20:00.000Z",
  });
  const dirtyAdvanced = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Dirty Advanced",
    body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:10:00.000Z",
  });
  const dirtyVanished = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Dirty Vanished",
    body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:05:00.000Z",
  });

  await a.documents.load();
  // Load several docs and keep local state (viewports, local-only draft, dirty edits).
  await a.drawings.ensureLoaded(unchanged.id);
  await a.drawings.ensureLoaded(bgAdvanced.id);
  await a.drawings.open(openAdvanced.id);
  const openKey = a.drawings.current().clientKey;
  const unchangedKey = get(a.drawings).items.find((d) => d.id === unchanged.id).clientKey;
  a.drawings.setViewport(openAdvanced.id, { scrollX: 150, scrollY: -75, zoom: { value: 1.25 } });

  // Create a local-only draft drawing with edits (not persisted yet), then switch back to openAdvanced without flushing the local draft?
  // Note: open() flushes outgoing tab; so create local blank tab without editing it (stays local-only), or create after setting up dirty recipes.
  const localDraft = a.drawings.create();
  const localDraftKey = localDraft.clientKey;
  await a.drawings.open(openAdvanced.id);

  // Make two recipes dirty locally (neither flushed yet).
  await a.recipes.ensureLoaded(dirtyAdvanced.id);
  a.recipes.change(dirtyAdvanced.id, { operations: [], inputs: ["my local advanced edit"] });
  await a.recipes.ensureLoaded(dirtyVanished.id);
  a.recipes.change(dirtyVanished.id, { operations: [], inputs: ["my local vanished edit"] });

  // Disconnect A's SSE events to simulate a stream.reset gap where events were missed.
  a.stopEvents();

  // Mutate Marasi directly while A is blind to SSE:
  // 1. Add a new remote drawing (created earlier than openAdvanced).
  const brandNew = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Brand New",
    body: { scene: { elements: [{ id: "new1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:12:00.000Z",
    updated_at: "2026-12-30T09:12:00.000Z",
  });
  // 2. Advance bgAdvanced to revision 2.
  marasi.docs.set(bgAdvanced.id, {
    ...marasi.docs.get(bgAdvanced.id),
    name: "Bg Advanced v2",
    revision: 2,
    updated_at: "2026-12-30T09:30:00.000Z",
    body: { scene: { elements: [{ id: "bg1", isDeleted: false }, { id: "bg2", isDeleted: false }], appState: {} }, files: {}, attached: {} },
  });
  // 3. Delete vanishedClean.
  marasi.docs.delete(vanishedClean.id);
  // 4. Advance openAdvanced to revision 2.
  marasi.docs.set(openAdvanced.id, {
    ...marasi.docs.get(openAdvanced.id),
    name: "Open Advanced v2",
    revision: 2,
    updated_at: "2026-12-30T09:31:00.000Z",
    body: { scene: { elements: [{ id: "op1", isDeleted: false }, { id: "op2", isDeleted: false }], appState: { viewBackgroundColor: "#fafafa" } }, files: {}, attached: {} },
  });
  // 5. Advance dirtyAdvanced to revision 2 and delete dirtyVanished.
  marasi.docs.set(dirtyAdvanced.id, {
    ...marasi.docs.get(dirtyAdvanced.id),
    revision: 2,
    updated_at: "2026-12-30T09:32:00.000Z",
    body: { operations: [], inputs: ["server v2"], sources: [], attached: {} },
  });
  marasi.docs.delete(dirtyVanished.id);

  // Run resync() (as projectData.resync() does on stream.reset).
  await a.documents.resync();

  const dState = get(a.drawings);
  assert.deepEqual(
    dState.items.map((d) => d.id),
    [unchanged.id, bgAdvanced.id, brandNew.id, openAdvanced.id, localDraft.id],
    "resync adds new docs in created_at order, drops clean vanished docs, and keeps local-only drafts",
  );
  assert.equal(dState.openId, openAdvanced.id);

  const unchangedAfter = dState.items.find((d) => d.id === unchanged.id);
  assert.equal(unchangedAfter.clientKey, unchangedKey, "unchanged doc keeps clientKey");
  assert.equal(unchangedAfter.loaded, true, "unchanged loaded doc stays loaded");
  assert.equal(unchangedAfter.remoteVersion, 0);

  const bgAfter = dState.items.find((d) => d.id === bgAdvanced.id);
  assert.equal(bgAfter.name, "Bg Advanced v2");
  assert.equal(bgAfter.revision, 2);
  assert.equal(bgAfter.loaded, false, "advanced clean background doc marked stale");

  const openAfter = dState.items.find((d) => d.id === openAdvanced.id);
  assert.equal(openAfter.clientKey, openKey, "open doc keeps clientKey (no remount)");
  assert.equal(openAfter.name, "Open Advanced v2");
  assert.equal(openAfter.revision, 2);
  assert.equal(openAfter.remoteVersion, 1, "open doc reloaded in place");
  assert.deepEqual(openAfter.scene.elements.map((e) => e.id), ["op1", "op2"]);
  assert.deepEqual(
    a.drawings.viewport(openAdvanced.id),
    { scrollX: 150, scrollY: -75, zoom: { value: 1.25 } },
    "local viewport survives resync",
  );

  const draftAfter = dState.items.find((d) => d.id === localDraft.id);
  assert.equal(draftAfter.clientKey, localDraftKey);
  assert.equal(draftAfter.persisted, false);

  // Dirty recipes (both advanced and vanished) are preserved intact.
  const rState = get(a.recipes);
  assert.deepEqual(
    rState.items.map((r) => r.id),
    [dirtyAdvanced.id, dirtyVanished.id],
  );
  assert.deepEqual(rState.items[0].inputs, ["my local advanced edit"]);
  assert.deepEqual(rState.items[1].inputs, ["my local vanished edit"]);
});

test("remote document.updated hydrates newly attached Drawing images live on the open tab while suppressing own 2-step attachment echo", async () => {
  const { a, b } = setupTwoClients();
  await Promise.all([a.documents.load(), b.documents.load()]);

  const tinyPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const localA = a.drawings.current().id;
  a.drawings.change(localA, {
    scene: {
      elements: [{ id: "img-1", type: "image", fileId: "file-1", isDeleted: false }],
      appState: { viewBackgroundColor: "#ffffff" },
    },
    files: {
      "file-1": { id: "file-1", mimeType: "image/png", dataURL: tinyPng, created: 1700000000000 },
    },
  });
  await a.drawings.flush(localA);
  await flushMicrotasks();

  // Client A's 2-step create (POST shell + upload + PUT) suppressed its own echoes.
  assert.equal(get(a.drawings).items.length, 1);
  assert.equal(a.drawings.current().remoteVersion, 0);
  const sharedId = a.drawings.current().id;

  // Client B loads the shared drawing and keeps it open.
  await b.drawings.ensureLoaded(sharedId);
  assert.equal(b.drawings.current().files["file-1"]?.dataURL, tinyPng);

  // Client A pastes a second image -> Client B reloads body + hydrates the new attachment live.
  const secondPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  a.drawings.change(sharedId, {
    scene: {
      elements: [
        { id: "img-1", type: "image", fileId: "file-1", isDeleted: false },
        { id: "img-2", type: "image", fileId: "file-2", isDeleted: false },
      ],
      appState: { viewBackgroundColor: "#ffffff" },
    },
    files: {
      "file-1": { id: "file-1", mimeType: "image/png", dataURL: tinyPng, created: 1700000000000 },
      "file-2": { id: "file-2", mimeType: "image/png", dataURL: secondPng, created: 1700000001000 },
    },
  });
  await a.drawings.flush(sharedId);
  await flushMicrotasks();

  const openB = b.drawings.current();
  assert.equal(openB.remoteVersion, 1);
  assert.equal(openB.files["file-1"]?.dataURL, tinyPng);
  assert.equal(openB.files["file-2"]?.dataURL, secondPng);
});
