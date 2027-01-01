import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { timed } from "../testTime.js";
import { createProjectData } from "../../stores/projectData.js";
import { createToolDocumentsApi } from "../../stores/toolDocumentsApi.js";
import { createToolDocuments, drawingKind, planDeleteDocument, recipeKind } from "./toolDocuments.js";
import { addPairCard, createDrawingCards } from "./drawingCards.js";
import { createChefSender } from "./cyberchef/send.js";
import {
  createFakeDocumentStore,
  DRAWING_SERVICE_KIND,
  RECIPE_SERVICE_KIND,
} from "./fakeDocumentStore.js";

function setupPersisted(options = {}) {
  const marasi = createFakeDocumentStore(options);
  const client = marasi.connect();
  const api = createToolDocumentsApi(client);
  const documents = createToolDocuments({ drawing: drawingKind, recipe: recipeKind }, { api });
  return {
    marasi,
    client,
    api,
    documents,
    drawings: documents.kind("drawing"),
    recipes: documents.kind("recipe"),
  };
}

test("load paginates metadata for both kinds, orders by created_at asc, opens most recently updated, and defers body fetches", async () => {
  const { marasi, client, documents, drawings, recipes } = setupPersisted({ pageSize: 1 });
  const oldest = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Architecture",
    body: { scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:05:00.000Z",
  });
  const middle = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Auth flow",
    body: { scene: { elements: [{ id: "e2", type: "rectangle", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:10:00.000Z",
    updated_at: "2026-12-30T09:30:00.000Z",
  });
  const newest = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Notes",
    body: { scene: { elements: [{ id: "e3", type: "rectangle", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:20:00.000Z",
    updated_at: "2026-12-30T09:20:00.000Z",
  });
  const recipe = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "JWT decode",
    body: { operations: [{ op: "From Base64", args: [] }], inputs: ["abc"], sources: [], attached: {} },
    created_at: "2026-12-30T09:15:00.000Z",
    updated_at: "2026-12-30T09:25:00.000Z",
  });

  await documents.load();

  assert.equal(get(documents.mode), "persisted");
  const drawingState = get(drawings);
  assert.deepEqual(
    drawingState.items.map((d) => d.id),
    [oldest.id, middle.id, newest.id],
    "tabs are ordered by created_at ascending",
  );
  assert.equal(drawingState.openId, middle.id, "opens the most recently updated drawing");
  assert.equal(
    drawingState.items.every((d) => d.loaded === false),
    true,
    "bodies stay unloaded until opened or needed",
  );

  const recipeState = get(recipes);
  assert.deepEqual(recipeState.items.map((r) => r.id), [recipe.id]);
  assert.equal(recipeState.openId, recipe.id);
  assert.equal(recipeState.items[0].loaded, false);

  const bodyGets = client.calls.filter((c) => c.method === "GET" && c.path !== "/documents/client/marasi-app");
  assert.deepEqual(bodyGets, [], "project load performs metadata list calls only");
  assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 }, "clean saved docs are not counted as unsaved");
});

test("when the service returns 404 on metadata list, falls back gracefully to in-memory mode with unsaved counts", async () => {
  const { marasi, documents, drawings, recipes } = setupPersisted({ notFound: true });
  await documents.load();

  assert.equal(get(documents.mode), "memory");
  assert.deepEqual(get(drawings).items.map((d) => d.name), ["Drawing 1"]);
  assert.deepEqual(get(recipes).items.map((r) => r.name), ["Recipe 1"]);

  drawings.change(drawings.current().id, {
    scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: {} },
  });
  await documents.flushAll();

  assert.deepEqual(marasi.writes, [], "memory fallback never sends writes to the document store");
  assert.deepEqual(get(documents.openCounts), { drawing: 1, recipe: 0 }, "memory fallback counts non-empty documents");
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

timed("empty project creates one unsaved blank tab per kind and never POSTs while untouched or viewport-only", async () => {
  const { marasi, documents, drawings, recipes } = setupPersisted();
  await documents.load();

  assert.deepEqual(get(drawings).items.map((d) => d.name), ["Drawing 1"]);
  assert.deepEqual(get(recipes).items.map((r) => r.name), ["Recipe 1"]);
  assert.equal(drawings.current().persisted, false);
  assert.equal(drawings.current().loaded, true);

  // Viewport-only update on blank drawing must not persist.
  drawings.change(drawings.current().id, {
    scene: { elements: [], appState: { scrollX: -120, scrollY: 40, zoom: { value: 1.5 } } },
  });
  await wait(800);
  assert.deepEqual(marasi.writes, []);
  assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 });
  assert.deepEqual(drawings.viewport(drawings.current().id), { scrollX: -120, scrollY: 40, zoom: { value: 1.5 } });
});

timed("editing a blank drawing debounces 500 ms, POSTs without deleted elements or viewport, and promotes id preserving clientKey", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  await documents.load();

  const blank = drawings.current();
  const localId = blank.id;
  const stableKey = blank.clientKey;

  drawings.change(localId, {
    scene: {
      elements: [
        { id: "e1", type: "rectangle", isDeleted: false },
        { id: "e2", type: "rectangle", isDeleted: true },
      ],
      appState: { viewBackgroundColor: "#f0f0f0", scrollX: -300, scrollY: 50, zoom: { value: 2 } },
    },
    files: {},
  });

  // Dirty immediately counts toward unsaved work; write waits for 500 ms debounce.
  assert.deepEqual(get(documents.openCounts), { drawing: 1, recipe: 0 });
  await wait(400);
  assert.equal(marasi.writes.length, 0, "does not POST before 500 ms debounce");

  await wait(150);
  assert.equal(marasi.writes.length, 1);
  assert.equal(marasi.writes[0].method, "POST");
  assert.deepEqual(marasi.writes[0].body, {
    scene: {
      elements: [{ id: "e1", type: "rectangle", isDeleted: false }],
      appState: { viewBackgroundColor: "#f0f0f0" },
    },
    files: {},
    attached: {},
  });

  const promoted = drawings.current();
  assert.notEqual(promoted.id, localId, "id promoted to server UUID");
  assert.equal(promoted.id, marasi.writes[0].id);
  assert.equal(promoted.clientKey, stableKey, "clientKey stays stable across promotion");
  assert.equal(promoted.persisted, true);
  assert.equal(promoted.revision, 1);
  assert.deepEqual(drawings.viewport(promoted.id), { scrollX: -300, scrollY: 50, zoom: { value: 2 } });
  assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 }, "clean saved doc clears unsaved count");

  // Panning/zooming after save never triggers a PUT or bumps revision.
  drawings.change(localId, {
    scene: {
      elements: [{ id: "e1", type: "rectangle", isDeleted: false }],
      appState: { viewBackgroundColor: "#f0f0f0", scrollX: -900, scrollY: 200, zoom: { value: 0.75 } },
    },
    files: {},
  });
  await wait(700);
  assert.equal(marasi.writes.length, 1, "viewport-only change triggers no write");
  assert.equal(drawings.current().revision, 1);
  assert.deepEqual(drawings.viewport(promoted.id), { scrollX: -900, scrollY: 200, zoom: { value: 0.75 } });
});

timed("renaming or attaching a blank tab persists it immediately via POST", async () => {
  const { marasi, documents, drawings, recipes } = setupPersisted();
  await documents.load();

  await drawings.rename(drawings.current().id, "Threat Model");
  assert.equal(marasi.writes.length, 1);
  assert.equal(marasi.writes[0].method, "POST");
  assert.equal(marasi.writes[0].name, "Threat Model");
  assert.equal(drawings.current().persisted, true);

  const blankRecipeId = recipes.current().id;
  recipes.change(blankRecipeId, {
    attached: { "finding:7": { kind: "finding", recordId: 7, artifactId: "a1", filename: "Recipe-1.cyberchef.txt" } },
  });
  await recipes.flush(blankRecipeId);
  assert.equal(marasi.writes.length, 2);
  assert.equal(marasi.writes[1].method, "POST");
  assert.equal(recipes.current().persisted, true);
  assert.equal(recipes.current().attached["finding:7"].artifactId, "a1");
});

timed("serialized autosave keeps at most one write in flight and coalesces edits made during an in-flight save", async () => {
  const { marasi, documents, recipes } = setupPersisted();
  await documents.load();

  const id = recipes.current().id;
  const gate = marasi.holdNextWrite();
  recipes.change(id, { operations: [{ op: "To Hex", args: [] }], inputs: ["one"] });

  // Wait for debounce to fire POST, which blocks at gate.
  await wait(550);
  await gate.entered;
  assert.equal(marasi.writes.length, 0, "POST is still in flight");

  // Make two more edits while POST is in flight.
  recipes.change(id, { operations: [{ op: "To Hex", args: [] }], inputs: ["two"] });
  recipes.change(id, { operations: [{ op: "To Hex", args: [] }], inputs: ["three"] });
  await wait(600);
  assert.equal(marasi.writes.length, 0, "no second write starts while first is in flight");

  // Release first write; follow-up PUT coalesces both edits into one write with "three".
  gate.release();
  await wait(600);
  assert.equal(marasi.writes.length, 2);
  assert.equal(marasi.writes[0].method, "POST");
  assert.deepEqual(marasi.writes[0].body.inputs, ["one"]);
  assert.equal(marasi.writes[1].method, "PUT");
  assert.deepEqual(marasi.writes[1].body.inputs, ["three"]);
  assert.equal(recipes.current().revision, 2);
});

timed("re-attaching a saved recipe after project reload preserves and updates its attached Artifact mapping", async () => {
  const { marasi, documents, recipes } = setupPersisted();
  await documents.load();

  const id = recipes.current().id;
  recipes.change(id, {
    operations: [{ op: "URL Decode", args: [] }],
    inputs: ["hello%20world"],
    sources: [{ pairId: "p-1", part: "request", bodyOnly: false, inserted: "hello%20world" }],
    attached: { "finding:42": { kind: "finding", recordId: 42, artifactId: "art-1", filename: "Recipe-1.cyberchef.txt" } },
  });
  await recipes.flush(id);
  const savedId = recipes.current().id;

  // Simulate project switch / app restart: clear and reload from Marasi.
  documents.clear();
  await documents.load();
  const reloaded = await recipes.ensureLoaded(savedId);
  assert.deepEqual(reloaded.operations, [{ op: "URL Decode", args: [] }]);
  assert.deepEqual(reloaded.inputs, ["hello%20world"]);
  assert.deepEqual(reloaded.sources, [{ pairId: "p-1", part: "request", bodyOnly: false, inserted: "hello%20world" }]);
  assert.deepEqual(reloaded.attached["finding:42"], {
    kind: "finding",
    recordId: 42,
    artifactId: "art-1",
    filename: "Recipe-1.cyberchef.txt",
  });

  // Replace the Artifact link and verify it persists.
  recipes.change(savedId, {
    attached: { "finding:42": { kind: "finding", recordId: 42, artifactId: "art-2", filename: "Recipe-1.cyberchef.txt" } },
  });
  await recipes.flush(savedId);
  assert.equal(marasi.docs.get(savedId).body.attached["finding:42"].artifactId, "art-2");
});

timed("switching tabs flushes the outgoing tab immediately and lazily loads the newly opened tab", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  const first = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "First",
    body: { scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:10:00.000Z",
  });
  const second = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Second",
    body: { scene: { elements: [{ id: "e2", type: "ellipse", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:05:00.000Z",
  });

  await documents.load();
  await drawings.ensureLoaded(first.id);
  drawings.change(first.id, {
    scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }, { id: "e3", type: "text", isDeleted: false }], appState: {} },
  });

  // Switch immediately without waiting 500 ms.
  await drawings.open(second.id);
  await wait(10);

  assert.equal(marasi.writes.length, 1, "outgoing tab flushed immediately on tab switch");
  assert.equal(marasi.writes[0].id, first.id);
  assert.equal(marasi.writes[0].body.scene.elements.length, 2);
  assert.equal(drawings.current().id, second.id);
  assert.equal(drawings.current().loaded, true);
  assert.deepEqual(drawings.current().scene.elements.map((e) => e.id), ["e2"]);
});

timed("duplicate fetches an unopened doc first, flushes a dirty doc, copies content without attached Artifacts, and persists", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  const unopened = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Saved",
    body: {
      scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: { viewBackgroundColor: "#fff" } },
      files: {},
      attached: { "finding:1": { kind: "finding", recordId: 1, artifactId: "a1", filename: "Saved.excalidraw.svg" } },
    },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });
  marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Open",
    body: { scene: { elements: [], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:10:00.000Z",
  });

  await documents.load();
  assert.equal(get(drawings).items.find((d) => d.id === unopened.id).loaded, false);

  const copy = await drawings.duplicate(unopened.id);
  assert.equal(copy.persisted, true);
  assert.equal(copy.name, "Saved copy");
  assert.deepEqual(copy.scene.elements.map((e) => e.id), ["e1"]);
  assert.deepEqual(copy.attached, {});
  assert.equal(marasi.docs.has(copy.id), true);
  assert.equal(drawings.current().id, copy.id);
});

timed("remove deletes via DELETE, treats 404 as already deleted, and creates an unsaved blank tab when the last is removed", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  const first = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Drawing 1",
    body: { scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });
  const second = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Drawing 2",
    body: { scene: { elements: [{ id: "e2", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:05:00.000Z",
  });

  await documents.load();
  await drawings.remove(second.id);
  assert.equal(marasi.docs.has(second.id), false);

  // Already gone on server (404): should still remove locally without throwing.
  marasi.docs.delete(first.id);
  await drawings.remove(first.id);

  const state = get(drawings);
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].persisted, false);
  assert.equal(state.items[0].name, "Drawing 3");
  await wait(700);
  assert.equal(marasi.docs.size, 0, "fresh blank tab after deleting last is not POSTed");
});

timed("switching projects or connections mid-save drops stale responses and never writes into the new project", async () => {
  const { marasi, client, documents, drawings } = setupPersisted();
  await documents.load();

  const localId = drawings.current().id;
  const gate = marasi.holdNextWrite();
  drawings.change(localId, {
    scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: {} },
  });
  await wait(550);
  await gate.entered;

  // Switch project while POST is in flight.
  documents.clear();
  const projectTwoDoc = drawings.current();
  const projectTwoKey = projectTwoDoc.clientKey;

  // Release the stale POST from project 1; it must not touch project 2's state.
  gate.release();
  await wait(600);
  assert.equal(drawings.current().clientKey, projectTwoKey);
  assert.equal(drawings.current().persisted, false);
  assert.deepEqual(drawings.current().scene, null);

  // Now test connection switch mid-save: client.leave() supersedes bound writes.
  const writesBefore = marasi.writes.length;
  const gate2 = marasi.holdNextWrite();
  drawings.change(drawings.current().id, {
    scene: { elements: [{ id: "e2", type: "rectangle", isDeleted: false }], appState: {} },
  });
  await wait(550);
  await gate2.entered;
  client.leave();
  // Queue a second edit after connection left — its bound call must reject superseded unsent.
  drawings.change(drawings.current().id, {
    scene: { elements: [{ id: "e2", type: "rectangle", isDeleted: false }, { id: "e3", type: "rectangle", isDeleted: false }], appState: {} },
  });
  gate2.release();
  await wait(600);
  assert.equal(marasi.writes.length, writesBefore + 1, "superseded follow-up write was never sent");
});

timed("off-page Add to Drawing fetches an unopened drawing body first so existing elements are preserved", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  const background = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Background",
    body: {
      scene: { elements: [{ id: "existing-shape", type: "rectangle", x: 10, y: 10, width: 50, height: 50, isDeleted: false }], appState: {} },
      files: {},
      attached: {},
    },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });
  marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Active",
    body: { scene: { elements: [], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:10:00.000Z",
  });

  await documents.load();
  const cards = createDrawingCards(drawings, { viewport: () => ({ width: 1000, height: 600 }) });

  const result = await cards.add({ kind: "pair", id: "p-1" }, { target: background.id });
  assert.equal(result.drawing.id, background.id);
  const stored = get(drawings).items.find((d) => d.id === background.id);
  assert.deepEqual(
    stored.scene.elements.map((e) => e.id),
    ["existing-shape", result.element.id],
    "card appended without overwriting existing elements",
  );
  await drawings.flush(background.id);
  assert.equal(marasi.docs.get(background.id).body.scene.elements.length, 2);
});

timed("planDeleteDocument fetches an unopened document body first so attached Artifacts trigger the Artifact-removal prompt", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  const withArtifact = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Evidence",
    body: {
      scene: { elements: [], appState: {} },
      files: {},
      attached: { "finding:9": { kind: "finding", recordId: 9, artifactId: "a9", filename: "Evidence.excalidraw.svg" } },
    },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });

  await documents.load();
  assert.equal(drawings.current().loaded, false);

  const plan = await planDeleteDocument(drawings, withArtifact.id, drawingKind.isEmpty);
  assert.equal(plan.action, "artifacts", "detects attached Artifacts after on-demand body fetch");
  assert.equal(plan.doc.id, withArtifact.id);
  assert.equal(marasi.docs.has(withArtifact.id), true, "document is not deleted before confirmation");
});

timed("duplicating a dirty open document flushes its pending edits first before creating the copy", async () => {
  const { marasi, documents, recipes } = setupPersisted();
  await documents.load();

  const localId = recipes.current().id;
  recipes.change(localId, { operations: [{ op: "To Base64", args: [] }], inputs: ["secret"] });
  // Duplicate immediately before the 500 ms autosave timer fires.
  const copy = await recipes.duplicate(localId);

  assert.equal(marasi.writes.length, 2, "flushed original then persisted copy");
  assert.equal(marasi.writes[0].method, "POST");
  assert.deepEqual(marasi.writes[0].body.inputs, ["secret"]);
  assert.equal(marasi.writes[1].method, "POST");
  assert.equal(marasi.writes[1].name, "Recipe 1 copy");
  assert.deepEqual(marasi.writes[1].body.inputs, ["secret"]);
  assert.equal(copy.persisted, true);
});

timed("clean persisted rename uses POST /rename with If-Match while dirty rename folds name into PUT", async () => {
  const { marasi, client, documents, drawings } = setupPersisted();
  const saved = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Initial",
    body: { scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
  });
  await documents.load();
  await drawings.ensureLoaded(saved.id);

  // Clean rename -> POST /rename with If-Match: "1".
  await drawings.rename(saved.id, "Renamed");
  const renameCall = client.calls.find((c) => c.method === "POST" && c.path.endsWith("/rename"));
  assert.ok(renameCall, "sent POST /rename");
  assert.equal(renameCall.headers["If-Match"], '"1"');
  assert.equal(drawings.current().revision, 2);

  // Dirty edit + immediate rename -> folded into one PUT with name + body + If-Match: "2".
  drawings.change(saved.id, {
    scene: { elements: [{ id: "e1", isDeleted: false }, { id: "e2", isDeleted: false }], appState: {} },
  });
  await drawings.rename(saved.id, "Renamed Again");
  const putCall = client.calls.find((c) => c.method === "PUT");
  assert.ok(putCall, "folded dirty edit and rename into PUT");
  assert.equal(putCall.headers["If-Match"], '"2"');
  assert.equal(putCall.body.name, "Renamed Again");
  assert.equal(putCall.body.body.scene.elements.length, 2);
  assert.equal(drawings.current().revision, 3);
});

test("concurrent ensureLoaded calls for the same unopened doc deduplicate into one GET", async () => {
  const { marasi, client, documents, drawings } = setupPersisted();
  const saved = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Shared",
    body: { scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
  });
  await documents.load();

  const [a, b] = await Promise.all([drawings.ensureLoaded(saved.id), drawings.ensureLoaded(saved.id)]);
  assert.equal(a.id, saved.id);
  assert.equal(b.id, saved.id);
  const getCalls = client.calls.filter((c) => c.method === "GET" && c.path.endsWith(`/${saved.id}`));
  assert.equal(getCalls.length, 1, "only one GET issued for concurrent ensureLoaded");
});

test("failed lazy load sets loadError without unhandled rejection on open(), and clears on retry, stream.open, and resync", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  const saved = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Flaky",
    body: { scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
  });
  await documents.load();

  marasi.beforeRequest = ({ method, path }) => {
    if (method === "GET" && path.endsWith(`/${saved.id}`)) {
      throw new Error("boom");
    }
  };

  // open() must not reject when background ensureLoaded fails; loadError is stored on the doc.
  const openRes = await drawings.open(saved.id);
  assert.equal(openRes, null);
  const failed = drawings.find(saved.id);
  assert.equal(failed.loaded, false);
  assert.equal(failed.loading, false);
  assert.ok(failed.loadError, "loadError recorded on failed ensureLoaded");
  assert.equal(typeof failed.loadError.message, "string");

  // stream.open clears loadError so a reconnected view can retry cleanly.
  await documents.onStreamOpen();
  assert.equal(drawings.find(saved.id).loadError, null, "stream.open clears loadError");

  // Fail again, then verify resync() clears loadError.
  await assert.rejects(() => drawings.ensureLoaded(saved.id));
  assert.ok(drawings.find(saved.id).loadError);
  await documents.resync();
  assert.equal(drawings.find(saved.id).loadError, null, "resync clears loadError");

  // Fail again, then succeed on explicit retry.
  await assert.rejects(() => drawings.ensureLoaded(saved.id));
  assert.ok(drawings.find(saved.id).loadError);
  marasi.beforeRequest = null;
  const loaded = await drawings.ensureLoaded(saved.id);
  assert.equal(loaded.loaded, true);
  assert.equal(loaded.loadError, null);
  assert.deepEqual(loaded.scene.elements.map((e) => e.id), ["e1"]);
});

test("cold-start Add to Drawing awaits initial metadata load, persists before toasting, and survives Excalidraw mount and restart", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  const saved = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Drawing 1",
    body: {
      scene: {
        elements: [{ id: "existing-card", type: "embeddable", link: "marasi://pair/p-old", isDeleted: false }],
        appState: {},
      },
      files: {},
      attached: {},
    },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });

  const data = createProjectData();
  data.register("tool-documents", {
    clear: documents.clear,
    load: documents.load,
    resync: documents.resync,
    defer: "demand",
  });
  // Cold start after bootstrap: tool-documents has cleared to an unloaded blank placeholder.
  await data.load(() => {}, () => true, { bootstrap: {} });
  assert.equal(data.isLoaded("tool-documents"), false);
  assert.equal(drawings.current().persisted, false);

  const ensureReady = async () => {
    const project = data.bind();
    await data.ensureLoaded("tool-documents");
    return project.live();
  };
  const cards = createDrawingCards(drawings, {
    viewport: () => ({ width: 1000, height: 600 }),
    ensureReady,
  });

  const toasts = [];
  const routes = [];
  const deps = {
    drawingCards: cards,
    drawings,
    goToRoute: (path) => routes.push(path),
    toastDone: (_store, message) => toasts.push({ kind: "done", message }),
    toastJump: (_store, message, action, onAction) => toasts.push({ kind: "jump", message, action, onAction }),
    toastDocumentError: (_store, label, err) => toasts.push({ kind: "error", label, err }),
  };

  // Trigger Add to Drawing while saved drawings are still unloaded.
  const result = await addPairCard(deps, {}, { ID: "p-new", Number: 7, Method: "GET", Path: "/ledger-proof" });
  assert.ok(result, "card added");
  assert.equal(result.drawing.id, saved.id, "added to the saved drawing, not the unloaded placeholder");
  assert.equal(marasi.docs.get(saved.id).body.scene.elements.length, 2, "persisted before toast");
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].kind, "jump");
  assert.equal(toasts[0].message, "Added #7 to Drawing 1");

  // Clicking Open and mounting Excalidraw (which calls ensureLoaded) must keep both cards.
  toasts[0].onAction();
  await data.ensureLoaded("tool-documents");
  assert.deepEqual(routes, ["/excalidraw"]);
  assert.deepEqual(
    drawings.current().scene.elements.map((e) => e.link),
    ["marasi://pair/p-old", "marasi://pair/p-new"],
  );

  // Restart simulation: clear + reload still has both cards persisted.
  await data.load(() => {}, () => true, { bootstrap: {} });
  await data.ensureLoaded("tool-documents");
  const afterRestart = await drawings.ensureLoaded(drawings.current().id);
  assert.deepEqual(
    afterRestart.scene.elements.map((e) => e.link),
    ["marasi://pair/p-old", "marasi://pair/p-new"],
  );

  // Failure gating: when persistence fails, no success toast is shown.
  toasts.length = 0;
  marasi.beforeRequest = ({ method }) => {
    if (method === "PUT") throw new Error("disk full");
  };
  const failed = await addPairCard(deps, {}, { ID: "p-fail", Number: 8, Method: "GET", Path: "/fail" });
  marasi.beforeRequest = null;
  assert.equal(failed, null);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].kind, "error");
  assert.equal(toasts[0].label, "Add to Drawing failed");

  // Project switch mid-cold-load cancels without mutating the new project or toasting.
  toasts.length = 0;
  await data.load(() => {}, () => true, { bootstrap: {} });
  const pendingAdd = addPairCard(deps, {}, { ID: "p-stale", Number: 9, Method: "GET", Path: "/stale" });
  data.clear();
  const staleResult = await pendingAdd;
  assert.equal(staleResult, null);
  assert.deepEqual(toasts, []);
});

test("cold-start Send to CyberChef awaits initial metadata load and creates a new recipe instead of appending to Recipe 1", async () => {
  const { marasi, documents, recipes } = setupPersisted();
  const saved = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Recipe 1",
    body: {
      operations: [],
      inputs: ["existing-1", "existing-2"],
      sources: [null, null],
      attached: {},
    },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });

  const data = createProjectData();
  data.register("tool-documents", {
    clear: documents.clear,
    load: documents.load,
    resync: documents.resync,
    defer: "demand",
  });
  // Cold start after bootstrap: tool-documents is deferred and unloaded.
  await data.load(() => {}, () => true, { bootstrap: {} });
  assert.equal(data.isLoaded("tool-documents"), false);

  const inbox = writable([]);
  const routes = [];
  const toasts = [];
  const send = createChefSender({
    recipes,
    inbox,
    ensureReady: async () => {
      const project = data.bind();
      await data.ensureLoaded("tool-documents");
      return project.live();
    },
    goToRoute: (path) => routes.push(path),
    toastDone: (_store, message) => toasts.push({ kind: "done", message }),
    toastError: (_store, label, err) => toasts.push({ kind: "error", label, err }),
  });

  // Cold editor-menu send (target: "new") before saved recipes have loaded.
  const coldOk = await send({ text: "COLD-MENU-MARKER" }, {}, "new");
  assert.equal(coldOk, true);
  assert.deepEqual(routes, ["/cyberchef"]);
  assert.deepEqual(get(inbox), ["COLD-MENU-MARKER"]);

  // CyberChefView mounts and calls ensureLoaded("tool-documents") — must keep Recipe 2 open.
  await data.ensureLoaded("tool-documents");
  const afterCold = get(recipes);
  assert.deepEqual(
    afterCold.items.map((r) => r.name),
    ["Recipe 1", "Recipe 2"],
    "preserves saved Recipe 1 and creates a new Recipe 2",
  );
  assert.equal(afterCold.items[0].id, saved.id);
  assert.equal(afterCold.openId, afterCold.items[1].id, "new Recipe 2 is open, not Recipe 1");
  assert.equal(afterCold.items[1].persisted, false);

  // Warm control matches cold behavior: creates Recipe 3.
  inbox.set([]);
  const warmOk = await send({ text: "WARM-MENU-MARKER" }, {}, "new");
  assert.equal(warmOk, true);
  assert.deepEqual(
    get(recipes).items.map((r) => r.name),
    ["Recipe 1", "Recipe 2", "Recipe 3"],
  );
  assert.equal(get(recipes).openId, get(recipes).items[2].id);

  // Cold send with target: null loads saved Recipe 1 instead of staying on the unloaded placeholder.
  await data.load(() => {}, () => true, { bootstrap: {} });
  inbox.set([]);
  routes.length = 0;
  const openOk = await send({ text: "COLD-OPEN-MARKER" }, {}, null);
  assert.equal(openOk, true);
  assert.equal(get(recipes).openId, saved.id);
  assert.deepEqual(get(inbox), ["COLD-OPEN-MARKER"]);

  // Project switch mid-cold-load cancels cleanly without mutating recipes or navigating.
  await data.load(() => {}, () => true, { bootstrap: {} });
  inbox.set([]);
  routes.length = 0;
  const pendingSend = send({ text: "STALE-MARKER" }, {}, "new");
  data.clear();
  assert.equal(await pendingSend, false);
  assert.deepEqual(get(inbox), []);
  assert.deepEqual(routes, []);
  assert.deepEqual(get(recipes).items.map((r) => r.name), ["Recipe 1"]);
});
