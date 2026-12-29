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

function connectClient(marasi, { onRemoteDeleted, onRemoteRenamed } = {}) {
  const client = marasi.connect();
  const api = createToolDocumentsApi(client);
  const documents = createToolDocuments(
    { drawing: drawingKind, recipe: recipeKind },
    { api, onRemoteDeleted, onRemoteRenamed },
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
  const renamedA = [];
  const renamedB = [];
  const a = connectClient(marasi, {
    onRemoteDeleted: (info) => deletedA.push(info),
    onRemoteRenamed: (info) => renamedA.push(info),
  });
  const b = connectClient(marasi, {
    onRemoteDeleted: (info) => deletedB.push(info),
    onRemoteRenamed: (info) => renamedB.push(info),
  });
  return { marasi, a, b, deletedA, deletedB, renamedA, renamedB };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

timed(
  "enters conflicted state on 412 PUT, dirty remote document.updated, and resync revision advance, pausing autosave and counting as unsaved",
  async () => {
    const { marasi, a, b } = setupTwoClients();
    const doc412 = marasi.seed({
      kind: DRAWING_SERVICE_KIND,
      name: "Conflict 412",
      body: { scene: { elements: [{ id: "e0", isDeleted: false }], appState: {} }, files: {}, attached: {} },
      created_at: "2026-12-30T09:00:00.000Z",
      updated_at: "2026-12-30T09:00:00.000Z",
    });
    const docLive = marasi.seed({
      kind: RECIPE_SERVICE_KIND,
      name: "Conflict Live",
      body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
      created_at: "2026-12-30T09:01:00.000Z",
      updated_at: "2026-12-30T09:01:00.000Z",
    });
    const docResync = marasi.seed({
      kind: RECIPE_SERVICE_KIND,
      name: "Conflict Resync",
      body: { operations: [], inputs: ["r1"], sources: [], attached: {} },
      created_at: "2026-12-30T09:02:00.000Z",
      updated_at: "2026-12-30T09:02:00.000Z",
    });

    await Promise.all([a.documents.load(), b.documents.load()]);
    await Promise.all([
      a.drawings.ensureLoaded(doc412.id),
      b.drawings.ensureLoaded(doc412.id),
      a.recipes.ensureLoaded(docLive.id),
      b.recipes.ensureLoaded(docLive.id),
      a.recipes.ensureLoaded(docResync.id),
    ]);

    // 1. 412 revision_conflict on PUT (A misses SSE while B writes rev 2).
    a.stopEvents();
    b.drawings.change(doc412.id, {
      scene: { elements: [{ id: "b-shape", isDeleted: false }], appState: {} },
    });
    await b.drawings.flush(doc412.id);

    a.drawings.change(doc412.id, {
      scene: { elements: [{ id: "a-shape", isDeleted: false }], appState: {} },
    });
    const res412 = await a.drawings.flush(doc412.id);
    assert.equal(res412.ok, false);

    const putCall = a.client.calls.findLast((c) => c.method === "PUT" && c.path.endsWith(`/${doc412.id}`));
    assert.equal(putCall.headers?.["If-Match"], '"1"', "PUT sends If-Match header");

    const d412 = get(a.drawings).items.find((d) => d.id === doc412.id);
    assert.ok(d412.conflict, "412 PUT puts document into conflict state");
    assert.equal(d412.conflict.serverRevision, 2);
    assert.equal(d412.saveError, null, "412 uses conflict bar rather than generic saveError");
    assert.deepEqual(d412.scene.elements.map((e) => e.id), ["a-shape"], "local edits preserved in memory");
    assert.equal(get(a.documents.openCounts).drawing, 1, "conflicted drawing counts as unsaved");

    // Further edits while conflicted stay in memory and do NOT trigger autosave PUTs.
    const putsBefore = a.client.calls.filter((c) => c.method === "PUT").length;
    a.drawings.change(doc412.id, {
      scene: { elements: [{ id: "a-shape-2", isDeleted: false }], appState: {} },
    });
    await wait(1000);
    await a.drawings.flush(doc412.id);
    assert.equal(
      a.client.calls.filter((c) => c.method === "PUT").length,
      putsBefore,
      "autosave and flush stay paused while conflicted",
    );
    assert.deepEqual(
      get(a.drawings).items.find((d) => d.id === doc412.id).scene.elements.map((e) => e.id),
      ["a-shape-2"],
    );

    // 2. Remote document.updated arrives on Client B while B has unsaved local edits on docLive.
    b.recipes.change(docLive.id, { operations: [{ op: "To Hex", args: [] }], inputs: ["b-local"] });
    const bPutsBefore = b.client.calls.filter((c) => c.method === "PUT").length;

    a.recipes.change(docLive.id, { operations: [], inputs: ["a-remote"] });
    await a.recipes.flush(docLive.id);

    const bLive = get(b.recipes).items.find((r) => r.id === docLive.id);
    assert.ok(bLive.conflict, "dirty remote document.updated enters conflict state immediately");
    assert.equal(bLive.conflict.serverRevision, 2);
    assert.deepEqual(bLive.inputs, ["b-local"]);
    assert.equal(get(b.documents.openCounts).recipe, 1, "conflicted recipe counts as unsaved");

    // Advancing past the 500 ms debounce must NOT fire a PUT on B.
    await wait(1000);
    assert.equal(b.client.calls.filter((c) => c.method === "PUT").length, bPutsBefore);

    // 3. resync() discovers a locally dirty Document's server revision advanced.
    a.recipes.change(docResync.id, { operations: [], inputs: ["a-dirty-resync"] });
    marasi.docs.set(docResync.id, {
      ...marasi.docs.get(docResync.id),
      revision: 3,
      updated_at: "2026-12-30T10:30:00.000Z",
      body: { operations: [], inputs: ["server-rev-3"], sources: [], attached: {} },
    });
    const aPutsBeforeResync = a.client.calls.filter((c) => c.method === "PUT").length;
    await a.documents.resync();
    await wait(1000);

    const aResync = get(a.recipes).items.find((r) => r.id === docResync.id);
    assert.ok(aResync.conflict, "resync marks dirty advanced document conflicted");
    assert.equal(aResync.conflict.serverRevision, 3);
    assert.deepEqual(aResync.inputs, ["a-dirty-resync"]);
    assert.equal(
      a.client.calls.filter((c) => c.method === "PUT").length,
      aPutsBeforeResync,
      "resync conflict cancels pending debounce timer",
    );
  },
);

const TINY_PNG_A =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const TINY_PNG_B =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const TINY_PNG_C =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

timed(
  "Keep mine fetches latest revision, ensures local attachments exist, PUTs with fresh If-Match, prunes unreferenced attachments, resumes autosave, and stays conflicted on concurrent 412",
  async () => {
    const { marasi, a, b } = setupTwoClients();
    await Promise.all([a.documents.load(), b.documents.load()]);

    // Client A creates a Drawing with image 1.
    const localA = a.drawings.current().id;
    a.drawings.change(localA, {
      scene: {
        elements: [{ id: "img-1", type: "image", fileId: "file-1", isDeleted: false }],
        appState: { viewBackgroundColor: "#ffffff" },
      },
      files: { "file-1": { id: "file-1", mimeType: "image/png", dataURL: TINY_PNG_A, created: 1 } },
    });
    await a.drawings.flush(localA);
    const docId = a.drawings.current().id;

    // Client B opens the drawing, removes file-1 (pruning its attachment!) and pastes file-2.
    await b.drawings.open(docId);
    b.drawings.change(docId, {
      scene: {
        elements: [{ id: "img-2", type: "image", fileId: "file-2", isDeleted: false }],
        appState: { viewBackgroundColor: "#ffffff" },
      },
      files: { "file-2": { id: "file-2", mimeType: "image/png", dataURL: TINY_PNG_B, created: 2 } },
    });

    // Meanwhile Client A disconnects SSE, keeps file-1 AND pastes file-3 locally.
    a.stopEvents();
    a.drawings.change(docId, {
      scene: {
        elements: [
          { id: "img-1", type: "image", fileId: "file-1", isDeleted: false },
          { id: "img-3", type: "image", fileId: "file-3", isDeleted: false },
        ],
        appState: { viewBackgroundColor: "#ffffff" },
      },
      files: {
        "file-1": { id: "file-1", mimeType: "image/png", dataURL: TINY_PNG_A, created: 1 },
        "file-3": { id: "file-3", mimeType: "image/png", dataURL: TINY_PNG_C, created: 3 },
      },
    });

    // Client B flushes first -> rev advances, file-1 attachment pruned, file-2 attachment uploaded.
    await b.drawings.flush(docId);
    const revAfterB = marasi.docs.get(docId).revision;
    assert.equal(marasi.attachmentsOf(docId).length, 1, "server has only B's file-2 attachment");

    // Client A flushes -> 412 conflict.
    const failed = await a.drawings.flush(docId);
    assert.equal(failed.ok, false);
    assert.ok(get(a.drawings).items.find((d) => d.id === docId).conflict);

    // Hold the PUT during Keep mine so Client B can race a write in between GET and PUT!
    const gate = marasi.holdNextWrite();
    const racingKeep = a.drawings.keepMine(docId);
    await gate.entered;
    // B saves another revision while A's Keep mine PUT is paused.
    marasi.docs.set(docId, {
      ...marasi.docs.get(docId),
      revision: revAfterB + 1,
      updated_at: "2026-12-30T11:00:00.000Z",
    });
    gate.release();
    const raceRes = await racingKeep;
    assert.equal(raceRes.ok, false);
    assert.equal(raceRes.conflict, true);
    const stillConflicted = get(a.drawings).items.find((d) => d.id === docId);
    assert.ok(stillConflicted.conflict, "concurrent 412 during Keep mine stays conflicted cleanly");
    assert.equal(stillConflicted.conflict.serverRevision, revAfterB + 1);

    // Now resolve cleanly with Keep mine.
    const resolved = await a.drawings.keepMine(docId);
    assert.equal(resolved.ok, true);

    const afterA = get(a.drawings).items.find((d) => d.id === docId);
    assert.equal(afterA.conflict, null, "conflict cleared after Keep mine");
    assert.equal(afterA.dirty, false);
    assert.equal(afterA.revision, revAfterB + 2);
    assert.equal(get(a.documents.openCounts).drawing, 0, "resolved drawing no longer counts as unsaved");

    // Verify server has BOTH file-1 (re-uploaded!) and file-3, and B's file-2 was pruned!
    const serverBody = marasi.docs.get(docId).body;
    assert.deepEqual(Object.keys(serverBody.files).sort(), ["file-1", "file-3"]);
    const serverAttIds = new Set(marasi.attachmentsOf(docId).map((att) => att.id));
    assert.equal(serverAttIds.size, 2, "unreferenced remote attachment pruned; only local files remain");
    assert.ok(serverAttIds.has(serverBody.files["file-1"].attachmentId));
    assert.ok(serverAttIds.has(serverBody.files["file-3"].attachmentId));

    // Autosave resumes on subsequent edits.
    a.drawings.change(docId, {
      scene: {
        elements: [
          { id: "img-1", type: "image", fileId: "file-1", isDeleted: false },
          { id: "img-3", type: "image", fileId: "file-3", isDeleted: false },
          { id: "after-resolve", type: "rectangle", isDeleted: false },
        ],
        appState: { viewBackgroundColor: "#ffffff" },
      },
      files: afterA.files,
    });
    await wait(600);
    assert.equal(marasi.docs.get(docId).revision, revAfterB + 3, "autosave resumed after Keep mine");
    assert.equal(get(a.drawings).items.find((d) => d.id === docId).dirty, false);
  },
);

test("Load theirs discards local edits, hydrates latest body and attachments, bumps remoteVersion preserving clientKey and viewport, and clears conflict", async () => {
  const { a, b } = setupTwoClients();
  await Promise.all([a.documents.load(), b.documents.load()]);

  // Client A creates a Drawing and a Recipe.
  const localDraw = a.drawings.current().id;
  a.drawings.change(localDraw, {
    scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: { viewBackgroundColor: "#ffffff" } },
  });
  await a.drawings.flush(localDraw);
  const drawId = a.drawings.current().id;

  const localRec = a.recipes.current().id;
  a.recipes.change(localRec, { operations: [], inputs: ["base"] });
  await a.recipes.flush(localRec);
  const recId = a.recipes.current().id;

  // Client B loads both, sets a local viewport on Drawing, and makes dirty local edits.
  await Promise.all([b.drawings.open(drawId), b.recipes.open(recId)]);
  const drawKeyB = b.drawings.current().clientKey;
  const recKeyB = b.recipes.current().clientKey;
  b.drawings.setViewport(drawId, { scrollX: -120, scrollY: 45, zoom: { value: 2 } });

  b.drawings.change(drawId, {
    scene: { elements: [{ id: "b-local", type: "text", isDeleted: false }], appState: { viewBackgroundColor: "#ffffff" } },
  });
  b.recipes.change(recId, { operations: [{ op: "To Hex", args: [] }], inputs: ["b-local-input"] });

  // Client A saves new content (with an image on Drawing and a >512 KiB input on Recipe) -> B enters conflict on both.
  const bigRemoteInput = "R".repeat(600 * 1024);
  a.drawings.change(drawId, {
    scene: {
      elements: [{ id: "a-img", type: "image", fileId: "remote-file", isDeleted: false }],
      appState: { viewBackgroundColor: "#f0f0f0" },
    },
    files: { "remote-file": { id: "remote-file", mimeType: "image/png", dataURL: TINY_PNG_B, created: 42 } },
  });
  await a.drawings.flush(drawId);

  a.recipes.change(recId, {
    operations: [{ op: "From Base64", args: [] }],
    inputs: ["tab-1", bigRemoteInput],
  });
  await a.recipes.flush(recId);

  assert.ok(b.drawings.current().conflict);
  assert.ok(b.recipes.current().conflict);
  assert.equal(get(b.documents.openCounts).drawing, 1);
  assert.equal(get(b.documents.openCounts).recipe, 1);

  // Client B chooses Load theirs on both.
  const resDraw = await b.drawings.loadTheirs(drawId);
  const resRec = await b.recipes.loadTheirs(recId);
  assert.equal(resDraw.ok, true);
  assert.equal(resRec.ok, true);

  const drawB = b.drawings.current();
  assert.equal(drawB.conflict, null);
  assert.equal(drawB.dirty, false);
  assert.equal(drawB.clientKey, drawKeyB, "clientKey preserved (no remount)");
  assert.equal(drawB.remoteVersion, 1, "remoteVersion bumped for in-place Excalidraw update");
  assert.deepEqual(drawB.scene.elements.map((e) => e.id), ["a-img"]);
  assert.equal(drawB.scene.appState.viewBackgroundColor, "#f0f0f0");
  assert.equal(drawB.files["remote-file"]?.dataURL, TINY_PNG_B, "remote image attachment hydrated");
  assert.deepEqual(
    b.drawings.viewport(drawId),
    { scrollX: -120, scrollY: 45, zoom: { value: 2 } },
    "local viewport preserved after Load theirs",
  );

  const recB = b.recipes.current();
  assert.equal(recB.conflict, null);
  assert.equal(recB.dirty, false);
  assert.equal(recB.clientKey, recKeyB);
  assert.equal(recB.remoteVersion, 1, "remoteVersion bumped for in-place CyberChef reload");
  assert.deepEqual(recB.operations, [{ op: "From Base64", args: [] }]);
  assert.deepEqual(recB.inputs, ["tab-1", bigRemoteInput], "spilled remote input hydrated");

  assert.deepEqual(get(b.documents.openCounts), { drawing: 0, recipe: 0 });
});

test("Save mine as a copy creates '<Name> (copy)' with copied attachments, switches to it, and reloads original to latest server revision", async () => {
  const { marasi, a, b } = setupTwoClients();
  await Promise.all([a.documents.load(), b.documents.load()]);

  // Client A creates "Auth Flow" with image A.
  const localA = a.drawings.current().id;
  await a.drawings.rename(localA, "Auth Flow");
  const docId = a.drawings.current().id;
  a.drawings.change(docId, {
    scene: {
      elements: [{ id: "img-a", type: "image", fileId: "file-a", isDeleted: false }],
      appState: { viewBackgroundColor: "#ffffff" },
    },
    files: { "file-a": { id: "file-a", mimeType: "image/png", dataURL: TINY_PNG_A, created: 1 } },
    attached: { "finding:1": { kind: "finding", recordId: "1", artifactId: "art-1", filename: "auth.svg" } },
  });
  await a.drawings.flush(docId);

  // Client B loads it and edits locally adding image C (unsaved).
  await b.drawings.open(docId);
  b.drawings.change(docId, {
    scene: {
      elements: [
        { id: "img-a", type: "image", fileId: "file-a", isDeleted: false },
        { id: "img-c", type: "image", fileId: "file-c", isDeleted: false },
      ],
      appState: { viewBackgroundColor: "#ffffff" },
    },
    files: {
      "file-a": { id: "file-a", mimeType: "image/png", dataURL: TINY_PNG_A, created: 1 },
      "file-c": { id: "file-c", mimeType: "image/png", dataURL: TINY_PNG_C, created: 3 },
    },
  });

  // Client A saves image B -> B enters conflict.
  a.drawings.change(docId, {
    scene: {
      elements: [{ id: "img-b", type: "image", fileId: "file-b", isDeleted: false }],
      appState: { viewBackgroundColor: "#eeeeee" },
    },
    files: { "file-b": { id: "file-b", mimeType: "image/png", dataURL: TINY_PNG_B, created: 2 } },
  });
  await a.drawings.flush(docId);

  assert.ok(b.drawings.current().conflict);

  // Client B chooses Save mine as a copy.
  const res = await b.drawings.saveMineAsCopy(docId);
  assert.equal(res.ok, true);
  assert.ok(res.copy);
  const copyId = res.copy.id;
  assert.notEqual(copyId, docId);

  const stateB = get(b.drawings);
  assert.equal(stateB.items.length, 2, "no duplicate tabs from own POST echo");
  assert.equal(stateB.openId, copyId, "switches to the new copy");

  const copyDoc = stateB.items.find((d) => d.id === copyId);
  assert.equal(copyDoc.name, "Auth Flow (copy)");
  assert.deepEqual(copyDoc.attached, {}, "copy does not steal original Logbook Artifacts");
  assert.equal(copyDoc.conflict, null);
  assert.equal(copyDoc.dirty, false);
  assert.deepEqual(copyDoc.scene.elements.map((e) => e.id), ["img-a", "img-c"]);
  assert.equal(copyDoc.files["file-a"]?.dataURL, TINY_PNG_A);
  assert.equal(copyDoc.files["file-c"]?.dataURL, TINY_PNG_C);

  // Copy owns independent attachments on the server.
  assert.equal(marasi.attachmentsOf(copyId).length, 2);

  // Original is reloaded to server's latest revision with conflict cleared.
  const origDoc = stateB.items.find((d) => d.id === docId);
  assert.equal(origDoc.conflict, null);
  assert.equal(origDoc.dirty, false);
  assert.equal(origDoc.revision, marasi.docs.get(docId).revision);
  assert.equal(origDoc.remoteVersion, 1);
  assert.deepEqual(origDoc.scene.elements.map((e) => e.id), ["img-b"]);
  assert.equal(origDoc.files["file-b"]?.dataURL, TINY_PNG_B);

  assert.equal(get(b.documents.openCounts).drawing, 0);

  // Deleting the original never breaks the copy's attachments.
  await a.drawings.remove(docId);
  assert.equal(marasi.attachmentsOf(copyId).length, 2);
});

test("clean Attach 412 silently re-reads latest revision, merges attached entry, and retries PUT; dirty Attach 412 enters conflict preserving the new attached entry", async () => {
  const { marasi, a, b } = setupTwoClients();
  const cleanDoc = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Clean Attach",
    body: {
      scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} },
      files: {},
      attached: { "finding:1": { kind: "finding", recordId: "1", artifactId: "art-1", filename: "old.svg" } },
    },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });
  const dirtyDoc = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Dirty Attach",
    body: { operations: [], inputs: ["base"], sources: [], attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:05:00.000Z",
  });

  await Promise.all([a.documents.load(), b.documents.load()]);
  await Promise.all([
    a.drawings.open(cleanDoc.id),
    b.drawings.open(cleanDoc.id),
    a.recipes.open(dirtyDoc.id),
    b.recipes.open(dirtyDoc.id),
  ]);

  // 1. Clean Attach 412: A disconnects SSE, B edits content & adds another attached entry (rev 2).
  a.stopEvents();
  b.drawings.change(cleanDoc.id, {
    scene: {
      elements: [
        { id: "e1", isDeleted: false },
        { id: "b-added", isDeleted: false },
      ],
      appState: {},
    },
    attached: {
      ...b.drawings.current().attached,
      "finding:2": { kind: "finding", recordId: "2", artifactId: "art-2", filename: "b.svg" },
    },
  });
  await b.drawings.flush(cleanDoc.id);
  assert.equal(marasi.docs.get(cleanDoc.id).revision, 2);

  // Client A (clean at rev 1) attaches finding:7 -> first PUT hits 412, silently merges & retries at rev 2 -> rev 3!
  const entry7 = { kind: "finding", recordId: "7", artifactId: "art-7", filename: "a.svg" };
  const attachRes = await a.drawings.setAttached(cleanDoc.id, "finding:7", entry7);
  assert.equal(attachRes.ok, true);

  const aClean = a.drawings.current();
  assert.equal(aClean.conflict, null, "clean attach 412 auto-merges without conflict");
  assert.equal(aClean.dirty, false);
  assert.equal(aClean.revision, 3);
  assert.equal(aClean.remoteVersion, 1, "adopted remote content bumps remoteVersion");
  assert.deepEqual(aClean.scene.elements.map((e) => e.id), ["e1", "b-added"], "remote edits preserved");
  assert.deepEqual(
    Object.keys(marasi.docs.get(cleanDoc.id).body.attached).sort(),
    ["finding:1", "finding:2", "finding:7"],
    "all attached entries merged cleanly on server",
  );
  assert.equal(get(a.documents.openCounts).drawing, 0);

  // 2. Dirty Attach 412: B saves rev 2 on dirtyDoc; A has unsaved local edits AND attaches finding:9.
  b.recipes.change(dirtyDoc.id, { operations: [], inputs: ["b-remote"] });
  await b.recipes.flush(dirtyDoc.id);

  a.recipes.change(dirtyDoc.id, { operations: [{ op: "To Hex", args: [] }], inputs: ["a-local"] });
  const entry9 = { kind: "finding", recordId: "9", artifactId: "art-9", filename: "recipe.txt" };
  const dirtyAttachRes = await a.recipes.setAttached(dirtyDoc.id, "finding:9", entry9);
  assert.equal(dirtyAttachRes.ok, false);
  assert.equal(dirtyAttachRes.conflict, true);

  const aDirty = a.recipes.current();
  assert.ok(aDirty.conflict, "dirty attach 412 enters conflict state");
  assert.deepEqual(aDirty.inputs, ["a-local"], "local content edits preserved");
  assert.deepEqual(aDirty.attached["finding:9"], entry9, "new attached entry preserved during conflict");

  // Resolving via Keep mine saves BOTH the local edits and the preserved attached entry.
  const kept = await a.recipes.keepMine(dirtyDoc.id);
  assert.equal(kept.ok, true);
  assert.deepEqual(marasi.docs.get(dirtyDoc.id).body.inputs, ["a-local"]);
  assert.deepEqual(marasi.docs.get(dirtyDoc.id).body.attached["finding:9"], entry9);
});

test("clean Rename 412 silently retries when remote name is unchanged (applying updated body) and toasts + adopts remote state when remote name also changed; dirty Rename folds into PUT", async () => {
  const { marasi, a, b, renamedA } = setupTwoClients();
  const bodyOnlyDoc = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Original Drawing",
    body: { scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    created_at: "2026-12-30T09:00:00.000Z",
    updated_at: "2026-12-30T09:00:00.000Z",
  });
  const bothRenamedDoc = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Original Recipe",
    body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
    created_at: "2026-12-30T09:05:00.000Z",
    updated_at: "2026-12-30T09:05:00.000Z",
  });
  const dirtyRenameDoc = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Dirty Recipe",
    body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
    created_at: "2026-12-30T09:10:00.000Z",
    updated_at: "2026-12-30T09:10:00.000Z",
  });

  await Promise.all([a.documents.load(), b.documents.load()]);
  await Promise.all([
    a.drawings.open(bodyOnlyDoc.id),
    b.drawings.open(bodyOnlyDoc.id),
    a.recipes.open(bothRenamedDoc.id),
    b.recipes.open(bothRenamedDoc.id),
    a.recipes.ensureLoaded(dirtyRenameDoc.id),
    b.recipes.ensureLoaded(dirtyRenameDoc.id),
  ]);

  a.stopEvents();

  // 1. Clean Rename 412 with unchanged remote name (B only edited body -> rev 2).
  b.drawings.change(bodyOnlyDoc.id, {
    scene: {
      elements: [
        { id: "e1", isDeleted: false },
        { id: "b-body-edit", isDeleted: false },
      ],
      appState: {},
    },
  });
  await b.drawings.flush(bodyOnlyDoc.id);

  const renameBodyOnlyRes = await a.drawings.rename(bodyOnlyDoc.id, "Renamed Drawing");
  assert.equal(renameBodyOnlyRes.ok, true);

  const aBodyOnly = a.drawings.current();
  assert.equal(aBodyOnly.name, "Renamed Drawing", "clean rename succeeded after silent retry");
  assert.equal(aBodyOnly.revision, 3);
  assert.equal(aBodyOnly.conflict, null);
  assert.equal(aBodyOnly.dirty, false);
  assert.equal(aBodyOnly.remoteVersion, 1, "updated remote body applied in place");
  assert.deepEqual(aBodyOnly.scene.elements.map((e) => e.id), ["e1", "b-body-edit"]);
  assert.equal(marasi.docs.get(bodyOnlyDoc.id).name, "Renamed Drawing");
  assert.equal(renamedA.length, 0, "no concurrent-rename toast when remote name was unchanged");

  const renameCalls = a.client.calls.filter((c) => c.method === "POST" && c.path.endsWith(`/${bodyOnlyDoc.id}/rename`));
  assert.equal(renameCalls.length, 2);
  assert.equal(renameCalls[0].headers?.["If-Match"], '"1"');
  assert.equal(renameCalls[1].headers?.["If-Match"], '"2"');

  // 2. Clean Rename 412 where remote name ALSO changed (B renamed + edited body).
  b.recipes.change(bothRenamedDoc.id, { operations: [{ op: "To Base64", args: [] }], inputs: ["b-v2"] });
  await b.recipes.rename(bothRenamedDoc.id, "Remote Name");
  assert.equal(marasi.docs.get(bothRenamedDoc.id).revision, 2);

  await a.recipes.open(bothRenamedDoc.id);
  const renameConflictRes = await a.recipes.rename(bothRenamedDoc.id, "My Attempted Name");
  assert.equal(renameConflictRes.ok, false);

  const aBoth = a.recipes.current();
  assert.equal(aBoth.name, "Remote Name", "adopted remote name");
  assert.equal(aBoth.revision, 2);
  assert.equal(aBoth.dirty, false);
  assert.equal(aBoth.conflict, null);
  assert.equal(aBoth.remoteVersion, 1, "adopted updated remote body on open tab");
  assert.deepEqual(aBoth.inputs, ["b-v2"]);
  assert.equal(marasi.docs.get(bothRenamedDoc.id).name, "Remote Name", "server name not overwritten");
  assert.equal(renamedA.length, 1);
  assert.equal(renamedA[0].name, "Remote Name");
  assert.equal(renamedA[0].message, "Remote Name was renamed on another client");

  // 3. Dirty persisted rename folds name + body into one PUT with If-Match and enters conflict on 412 preserving the new name.
  b.recipes.change(dirtyRenameDoc.id, { operations: [], inputs: ["b-racing"] });
  await b.recipes.flush(dirtyRenameDoc.id);

  a.recipes.change(dirtyRenameDoc.id, { operations: [], inputs: ["a-dirty-body"] });
  const dirtyRenameRes = await a.recipes.rename(dirtyRenameDoc.id, "My Dirty Rename");
  assert.equal(dirtyRenameRes.ok, false);
  assert.equal(dirtyRenameRes.conflict, true);

  const dirtyPut = a.client.calls.findLast((c) => c.method === "PUT" && c.path.endsWith(`/${dirtyRenameDoc.id}`));
  assert.equal(dirtyPut.headers?.["If-Match"], '"1"');
  assert.equal(dirtyPut.body?.name, "My Dirty Rename", "dirty rename folded name into PUT");
  assert.equal(
    a.client.calls.filter((c) => c.path.endsWith(`/${dirtyRenameDoc.id}/rename`)).length,
    0,
    "dirty rename did not call /rename",
  );

  const aDirty = get(a.recipes).items.find((r) => r.id === dirtyRenameDoc.id);
  assert.ok(aDirty.conflict);
  assert.equal(aDirty.name, "My Dirty Rename", "new local name preserved in conflict");
  assert.deepEqual(aDirty.inputs, ["a-dirty-body"]);
});

timed(
  "detached draft enters detached on remote delete, resync vanish, and 404 save, pauses autosave, and supports Save as new (with attachments & clientKey promotion) and Discard",
  async () => {
    const { marasi, a, b, deletedA } = setupTwoClients();
    await Promise.all([a.documents.load(), b.documents.load()]);

    // Client A creates a Drawing with an image and two Recipes.
    const localDraw = a.drawings.current().id;
    await a.drawings.rename(localDraw, "Network Map");
    const drawId = a.drawings.current().id;
    a.drawings.change(drawId, {
      scene: {
        elements: [{ id: "img-1", type: "image", fileId: "file-1", isDeleted: false }],
        appState: { viewBackgroundColor: "#ffffff" },
      },
      files: { "file-1": { id: "file-1", mimeType: "image/png", dataURL: TINY_PNG_A, created: 1 } },
    });
    await a.drawings.flush(drawId);

    const rec404 = marasi.seed({
      kind: RECIPE_SERVICE_KIND,
      name: "Gone On Save",
      body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
      created_at: "2026-12-30T09:10:00.000Z",
      updated_at: "2026-12-30T09:10:00.000Z",
    });
    const recResync = marasi.seed({
      kind: RECIPE_SERVICE_KIND,
      name: "Gone On Resync",
      body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
      created_at: "2026-12-30T09:15:00.000Z",
      updated_at: "2026-12-30T09:15:00.000Z",
    });
    await a.documents.resync();
    await Promise.all([
      a.recipes.ensureLoaded(rec404.id),
      a.recipes.ensureLoaded(recResync.id),
      b.drawings.open(drawId),
    ]);

    // 1. Remote document.deleted while Client A is locally dirty on Network Map.
    const drawKeyA = a.drawings.current().clientKey;
    a.drawings.setViewport(drawId, { scrollX: 33, scrollY: -44, zoom: { value: 1.5 } });
    a.drawings.change(drawId, {
      scene: {
        elements: [
          { id: "img-1", type: "image", fileId: "file-1", isDeleted: false },
          { id: "local-box", type: "rectangle", isDeleted: false },
        ],
        appState: { viewBackgroundColor: "#ffffff" },
      },
      files: { "file-1": { id: "file-1", mimeType: "image/png", dataURL: TINY_PNG_A, created: 1 } },
    });

    await b.drawings.remove(drawId);
    assert.equal(deletedA.length, 0, "dirty remote delete does not show clean-deleted toast");

    const detachedDraw = a.drawings.current();
    assert.equal(detachedDraw.detached, true, "dirty doc enters detached state on remote delete");
    assert.equal(detachedDraw.conflict, null);
    assert.equal(detachedDraw.clientKey, drawKeyA);
    assert.equal(get(a.documents.openCounts).drawing, 1, "detached draft counts as unsaved");

    // Autosave is paused while detached.
    const putsBefore = a.client.calls.filter((c) => c.method === "PUT").length;
    await wait(1000);
    assert.equal(a.client.calls.filter((c) => c.method === "PUT").length, putsBefore);

    // Save as new promotes seamlessly preserving clientKey & viewport, re-uploads image attachment, and resumes autosave!
    const savedNew = await a.drawings.saveDetachedAsNew(drawId);
    assert.equal(savedNew.ok, true);
    const promoted = a.drawings.current();
    assert.notEqual(promoted.id, drawId, "assigned new server UUID");
    assert.equal(promoted.clientKey, drawKeyA, "clientKey preserved (no remount)");
    assert.equal(promoted.detached, false);
    assert.equal(promoted.persisted, true);
    assert.equal(promoted.dirty, false);
    assert.equal(promoted.name, "Network Map");
    assert.deepEqual(promoted.scene.elements.map((e) => e.id), ["img-1", "local-box"]);
    assert.equal(marasi.attachmentsOf(promoted.id).length, 1, "image attachment re-uploaded onto new Document");
    assert.deepEqual(
      a.drawings.viewport(promoted.id),
      { scrollX: 33, scrollY: -44, zoom: { value: 1.5 } },
      "local viewport preserved across Save as new",
    );
    assert.equal(get(a.documents.openCounts).drawing, 0);

    // Subsequent edits autosave normally onto the newly created Document.
    const revAfterPromote = promoted.revision;
    a.drawings.change(promoted.id, {
      scene: {
        elements: [
          { id: "img-1", type: "image", fileId: "file-1", isDeleted: false },
          { id: "local-box", type: "rectangle", isDeleted: false },
          { id: "after-promote", type: "ellipse", isDeleted: false },
        ],
        appState: { viewBackgroundColor: "#ffffff" },
      },
      files: promoted.files,
    });
    await wait(600);
    assert.equal(marasi.docs.get(promoted.id).revision, revAfterPromote + 1, "autosave resumed after Save as new");

    // 2. 404 on PUT transitions dirty doc to detached.
    a.stopEvents();
    marasi.docs.delete(rec404.id);
    a.recipes.change(rec404.id, { operations: [], inputs: ["unsaved-404"] });
    const put404 = await a.recipes.flush(rec404.id);
    assert.equal(put404.ok, false);
    assert.equal(put404.detached, true);
    const r404 = get(a.recipes).items.find((r) => r.id === rec404.id);
    assert.equal(r404.detached, true);
    assert.equal(r404.saveError, null);
    assert.deepEqual(r404.inputs, ["unsaved-404"]);

    // 3. resync() finding a dirty doc vanished transitions it to detached.
    a.recipes.change(recResync.id, { operations: [], inputs: ["unsaved-resync"] });
    marasi.docs.delete(recResync.id);
    await a.documents.resync();
    const rResync = get(a.recipes).items.find((r) => r.id === recResync.id);
    assert.equal(rResync.detached, true);
    assert.deepEqual(rResync.inputs, ["unsaved-resync"]);
    assert.equal(get(a.documents.openCounts).recipe, 2);

    // 4. Discard removes detached tabs locally without sending DELETE and creates a fresh blank tab when last is discarded.
    const deletesBefore = a.client.calls.filter((c) => c.method === "DELETE").length;
    await a.recipes.open(rec404.id);
    a.recipes.discardDetached(rec404.id);
    assert.deepEqual(get(a.recipes).items.map((r) => r.id), [recResync.id]);
    assert.equal(get(a.recipes).openId, recResync.id, "switches to neighbor tab");
    assert.equal(get(a.documents.openCounts).recipe, 1);

    a.recipes.discardDetached(recResync.id);
    const afterDiscardAll = get(a.recipes);
    assert.equal(afterDiscardAll.items.length, 1);
    assert.equal(afterDiscardAll.items[0].persisted, false, "fresh blank tab created after discarding last detached doc");
    assert.equal(get(a.documents.openCounts).recipe, 0);
    assert.equal(
      a.client.calls.filter((c) => c.method === "DELETE").length,
      deletesBefore,
      "Discard does not send DELETE to server",
    );
  },
);

test("SSE document.updated arriving during clean Rename 412 recovery does not leave the renamed doc stuck in conflict", async () => {
  const { marasi, a, b } = setupTwoClients();
  const doc = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Original",
    body: { scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
  });
  await Promise.all([a.documents.load(), b.documents.load()]);
  await Promise.all([a.drawings.open(doc.id), b.drawings.open(doc.id)]);

  // B saves rev 2 while A missed that SSE event so A's clean rename hits 412.
  a.stopEvents();
  b.drawings.change(doc.id, {
    scene: { elements: [{ id: "e1", isDeleted: false }, { id: "b2", isDeleted: false }], appState: {} },
  });
  await b.drawings.flush(doc.id);

  // Re-wire A's SSE and intercept the 412 recovery GET to deliver a concurrent remote update mid-recovery.
  const stopAgain = wireEvents(a.client, a.documents);
  let injected = false;
  marasi.beforeRequest = ({ method, path }) => {
    if (!injected && method === "GET" && path.endsWith(`/${doc.id}`)) {
      injected = true;
      a.client.emit("document.updated", {
        id: doc.id,
        owner_type: "client",
        owner_id: "marasi-app",
        kind: DRAWING_SERVICE_KIND,
        name: "Original",
        revision: 2,
        created_at: marasi.docs.get(doc.id).created_at,
        updated_at: marasi.docs.get(doc.id).updated_at,
      });
    }
  };

  const res = await a.drawings.rename(doc.id, "Clean Renamed");
  marasi.beforeRequest = null;
  stopAgain();

  assert.equal(res.ok, true);
  const after = a.drawings.current();
  assert.equal(after.name, "Clean Renamed");
  assert.equal(after.conflict, null, "clean rename 412 recovery must not leave doc in conflict");
  assert.equal(after.dirty, false);
  assert.equal(after.revision, 3);
});

test("SSE document.updated arriving during clean Attach 412 recovery does not leave the attached doc stuck in conflict", async () => {
  const { marasi, a, b } = setupTwoClients();
  const doc = marasi.seed({
    kind: DRAWING_SERVICE_KIND,
    name: "Attach Target",
    body: { scene: { elements: [{ id: "e1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
  });
  await Promise.all([a.documents.load(), b.documents.load()]);
  await Promise.all([a.drawings.open(doc.id), b.drawings.open(doc.id)]);

  a.stopEvents();
  b.drawings.change(doc.id, {
    scene: { elements: [{ id: "e1", isDeleted: false }, { id: "b2", isDeleted: false }], appState: {} },
  });
  await b.drawings.flush(doc.id);

  const stopAgain = wireEvents(a.client, a.documents);
  let injected = false;
  marasi.beforeRequest = ({ method, path }) => {
    if (!injected && method === "GET" && path.endsWith(`/${doc.id}`)) {
      injected = true;
      a.client.emit("document.updated", {
        id: doc.id,
        owner_type: "client",
        owner_id: "marasi-app",
        kind: DRAWING_SERVICE_KIND,
        name: "Attach Target",
        revision: 2,
        created_at: marasi.docs.get(doc.id).created_at,
        updated_at: marasi.docs.get(doc.id).updated_at,
      });
    }
  };

  const entry = { kind: "finding", recordId: "5", artifactId: "art-5", filename: "a.svg" };
  const res = await a.drawings.setAttached(doc.id, "finding:5", entry);
  marasi.beforeRequest = null;
  stopAgain();

  assert.equal(res.ok, true);
  const after = a.drawings.current();
  assert.equal(after.conflict, null, "clean attach 412 recovery must not leave doc in conflict");
  assert.equal(after.dirty, false);
  assert.equal(after.revision, 3);
  assert.deepEqual(after.attached["finding:5"], entry);
});

test("SSE document.updated arriving during post-PUT attachment pruning reloads cleanly instead of entering a false conflict", async () => {
  const { marasi, a, b } = setupTwoClients();
  await Promise.all([a.documents.load(), b.documents.load()]);

  // Create a drawing with image A on Client A.
  const localA = a.drawings.current().id;
  a.drawings.change(localA, {
    scene: {
      elements: [{ id: "img-a", type: "image", fileId: "file-a", isDeleted: false }],
      appState: { viewBackgroundColor: "#ffffff" },
    },
    files: { "file-a": { id: "file-a", mimeType: "image/png", dataURL: TINY_PNG_A, created: 1 } },
  });
  await a.drawings.flush(localA);
  const docId = a.drawings.current().id;
  await b.drawings.open(docId);

  // Pause DELETE /attachments/... during A's pruning so B can save rev N+1 while A is pruning!
  let releasePrune;
  let enteredPrune;
  const pruneEntered = new Promise((resolve) => (enteredPrune = resolve));
  const pruneGate = new Promise((resolve) => (releasePrune = resolve));
  marasi.beforeRequest = async ({ method, path }) => {
    if (method === "DELETE" && path.includes("/attachments/")) {
      enteredPrune();
      await pruneGate;
    }
  };

  // Client A removes image A -> PUT succeeds, then starts pruning file-a.
  a.drawings.change(docId, {
    scene: { elements: [{ id: "rect-a", type: "rectangle", isDeleted: false }], appState: { viewBackgroundColor: "#ffffff" } },
    files: {},
  });
  const flushA = a.drawings.flush(docId);
  await pruneEntered;

  // While A is mid-prune (its PUT already succeeded!), Client B saves rev N+1.
  marasi.beforeRequest = null;
  // Wait microtasks so B's clean reload of A's PUT lands first, or update directly from B.
  for (let i = 0; i < 8; i++) await Promise.resolve();
  b.drawings.change(docId, {
    scene: {
      elements: [
        { id: "rect-a", type: "rectangle", isDeleted: false },
        { id: "rect-b", type: "ellipse", isDeleted: false },
      ],
      appState: { viewBackgroundColor: "#ffffff" },
    },
    files: {},
  });
  await b.drawings.flush(docId);

  releasePrune();
  await flushA;
  for (let i = 0; i < 8; i++) await Promise.resolve();

  const afterA = a.drawings.current();
  assert.equal(afterA.conflict, null, "remote update during attachment pruning must not enter false conflict");
  assert.equal(afterA.dirty, false);
  assert.equal(afterA.revision, marasi.docs.get(docId).revision);
  assert.deepEqual(afterA.scene.elements.map((e) => e.id), ["rect-a", "rect-b"]);
});

test("consecutive offline renames preserve previousNameBeforeRename so a concurrent remote rename is detected on reconnect", async () => {
  const { marasi, a, b, renamedA } = setupTwoClients();
  const doc = marasi.seed({
    kind: RECIPE_SERVICE_KIND,
    name: "Original Name",
    body: { operations: [], inputs: ["v1"], sources: [], attached: {} },
  });
  await Promise.all([a.documents.load(), b.documents.load()]);
  await Promise.all([a.recipes.open(doc.id), b.recipes.open(doc.id)]);

  // Client A goes offline (SSE stopped + POST /rename fails with unreachable).
  a.stopEvents();
  marasi.beforeRequest = ({ method, path }) => {
    if (method === "POST" && path.endsWith("/rename")) {
      const err = new Error("offline");
      err.code = "unreachable";
      throw err;
    }
  };

  // Client A renames twice while offline: Original Name -> Local 1 -> Local 2.
  const first = await a.recipes.rename(doc.id, "Local 1");
  assert.equal(first.ok, false);
  const second = await a.recipes.rename(doc.id, "Local 2");
  assert.equal(second.ok, false);

  // Meanwhile Client B renames Original Name -> Remote Winner.
  marasi.beforeRequest = null;
  await b.recipes.rename(doc.id, "Remote Winner");
  assert.equal(marasi.docs.get(doc.id).name, "Remote Winner");

  // Client A reconnects and retries -> MUST detect concurrent remote rename instead of overwriting it!
  const retryRes = await a.recipes.retrySave(doc.id);
  assert.equal(retryRes.ok, false);
  assert.equal(retryRes.remoteRenamed, true);
  assert.equal(marasi.docs.get(doc.id).name, "Remote Winner", "remote rename must not be silently overwritten");
  assert.equal(a.recipes.current().name, "Remote Winner");
  assert.equal(renamedA.length, 1);
  assert.equal(renamedA[0].name, "Remote Winner");
});






