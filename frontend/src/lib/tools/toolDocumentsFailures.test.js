import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { timed } from "../testTime.js";
import { serviceError, unreachable } from "../service/errors.js";
import { createToolDocumentsApi } from "../../stores/toolDocumentsApi.js";
import { createToolDocuments, drawingKind, recipeKind } from "./toolDocuments.js";
import {
  createFakeDocumentStore,
  DRAWING_SERVICE_KIND,
  RECIPE_SERVICE_KIND,
} from "./fakeDocumentStore.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const makePngDataUrl = (byteLength) => {
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i & 0xff;
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
};

function setup(options = {}) {
  const marasi = createFakeDocumentStore(options);
  const client = marasi.connect();
  const api = createToolDocumentsApi(client);
  const documents = createToolDocuments(
    { drawing: drawingKind, recipe: recipeKind },
    { api },
  );
  const stopStream = client.on("stream.open", documents.onStreamOpen);
  return {
    marasi,
    client,
    api,
    documents,
    drawings: documents.kind("drawing"),
    recipes: documents.kind("recipe"),
    stopStream,
  };
}

timed(
  "save failures keep content in memory, record structured saveError messages, count as unsaved, and clear on manual retry",
  async () => {
    const { marasi, documents, drawings, recipes } = setup({
      maxBodyBytes: 1200,
      maxAttachmentBytes: 256,
    });
    await documents.load();

    // 1. Unreachable failure
    marasi.beforeRequest = ({ method }) => {
      if (method === "POST" || method === "PUT") {
        throw unreachable("http://127.0.0.1:8080/documents/client/marasi-app");
      }
    };
    const d1 = drawings.current();
    drawings.change(d1.id, {
      scene: { elements: [{ id: "keep-me", type: "rectangle", isDeleted: false }], appState: {} },
    });
    assert.deepEqual(get(documents.openCounts), { drawing: 1, recipe: 0 });
    assert.equal(get(documents.pendingSaves), true, "debounced save is pending before it runs");

    await wait(550);
    const failedUnreachable = drawings.current();
    assert.equal(failedUnreachable.scene.elements[0].id, "keep-me", "content remains in memory");
    assert.deepEqual(failedUnreachable.saveError, {
      code: "unreachable",
      message: "Couldn't reach Marasi",
      transient: true,
    });
    assert.deepEqual(get(documents.openCounts), { drawing: 1, recipe: 0 }, "failed save counts as unsaved");
    assert.equal(get(documents.pendingSaves), false, "failed save is not pending a flush");

    // Manual Retry succeeds once service is reachable again.
    marasi.beforeRequest = null;
    const retryRes = await drawings.retrySave(failedUnreachable.id);
    assert.equal(retryRes.ok, true);
    assert.equal(drawings.current().saveError, null);
    assert.equal(drawings.current().dirty, false);
    assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 });
    assert.equal(get(documents.pendingSaves), false);

    // 2. Timeout failure
    marasi.beforeRequest = ({ method }) => {
      if (method === "PUT") {
        throw unreachable("http://127.0.0.1:8080/documents/client/marasi-app", null, { timedOut: true });
      }
    };
    drawings.change(drawings.current().id, {
      scene: { elements: [{ id: "timed-out", type: "rectangle", isDeleted: false }], appState: {} },
    });
    await wait(550);
    assert.deepEqual(drawings.current().saveError, {
      code: "timeout",
      message: "Save timed out",
      transient: true,
    });

    // 3. Server refusal with custom message
    marasi.beforeRequest = ({ method, path }) => {
      if (method === "PUT") {
        throw serviceError({
          method,
          path,
          status: 400,
          body: { error: "bad_request", message: "Project is read-only" },
        });
      }
    };
    await drawings.retrySave(drawings.current().id);
    assert.deepEqual(drawings.current().saveError, {
      code: "bad_request",
      message: "Project is read-only",
      transient: false,
    });

    // 4. 413 attachment_too_large on Drawing image
    marasi.beforeRequest = null;
    drawings.change(drawings.current().id, {
      scene: {
        elements: [{ id: "img-1", type: "image", fileId: "big-img", isDeleted: false }],
        appState: {},
      },
      files: {
        "big-img": { id: "big-img", mimeType: "image/png", dataURL: makePngDataUrl(400), created: 1 },
      },
    });
    await drawings.flush(drawings.current().id);
    assert.deepEqual(drawings.current().saveError, {
      code: "attachment_too_large",
      message: "Image exceeds 20 MiB limit",
      transient: false,
    });

    // 5. 413 document_too_large on Drawing body
    drawings.change(drawings.current().id, {
      scene: {
        elements: Array.from({ length: 30 }, (_, i) => ({
          id: `shape-${i}`,
          type: "rectangle",
          text: "x".repeat(60),
          isDeleted: false,
        })),
        appState: {},
      },
      files: {},
    });
    await drawings.flush(drawings.current().id);
    assert.deepEqual(drawings.current().saveError, {
      code: "document_too_large",
      message: "Drawing exceeds 5 MiB limit",
      transient: false,
    });

    // 6. 413 attachment_too_large and document_too_large on Recipe
    const r1 = recipes.current();
    recipes.change(r1.id, {
      operations: [],
      inputs: ["A".repeat(512 * 1024 + 64)],
      sources: [],
    });
    await recipes.flush(r1.id);
    assert.deepEqual(recipes.current().saveError, {
      code: "attachment_too_large",
      message: "Input exceeds 20 MiB limit",
      transient: false,
    });

    recipes.change(recipes.current().id, {
      operations: Array.from({ length: 40 }, (_, i) => ({ op: `Op-${i}`, args: ["y".repeat(40)] })),
      inputs: ["small"],
      sources: [],
    });
    await recipes.flush(recipes.current().id);
    assert.deepEqual(recipes.current().saveError, {
      code: "document_too_large",
      message: "Recipe exceeds 5 MiB limit",
      transient: false,
    });
  },
);

timed(
  "transient failures auto-retry on stream.open and resync, while 413 size limits wait until content changes",
  async () => {
    const { marasi, client, documents, drawings, recipes } = setup({
      maxBodyBytes: 800,
    });
    await documents.load();

    // Drawing fails with transient unreachable error; Recipe fails with non-transient 413.
    marasi.beforeRequest = ({ method, body }) => {
      if (method === "POST" && body?.kind === DRAWING_SERVICE_KIND) {
        throw unreachable("http://127.0.0.1:8080/documents/client/marasi-app");
      }
    };
    drawings.change(drawings.current().id, {
      scene: { elements: [{ id: "e1", type: "rectangle", isDeleted: false }], appState: {} },
    });
    recipes.change(recipes.current().id, {
      operations: Array.from({ length: 30 }, (_, i) => ({ op: `Op-${i}`, args: ["z".repeat(40)] })),
      inputs: ["x"],
      sources: [],
    });
    await wait(550);

    assert.equal(drawings.current().saveError?.code, "unreachable");
    assert.equal(drawings.current().saveError?.transient, true);
    assert.equal(recipes.current().saveError?.code, "document_too_large");
    assert.equal(recipes.current().saveError?.transient, false);

    // Reconnect (stream.open): transient drawing auto-retries and saves, 413 recipe does NOT retry.
    marasi.beforeRequest = null;
    const callsBeforeStream = client.calls.length;
    client.emit("stream.open", null);
    await wait(50);

    assert.equal(drawings.current().saveError, null);
    assert.equal(drawings.current().dirty, false);
    assert.equal(drawings.current().persisted, true);
    assert.equal(recipes.current().saveError?.code, "document_too_large", "413 must not auto-retry on stream.open");
    const recipeCallsAfterStream = client.calls
      .slice(callsBeforeStream)
      .filter((c) => c.body?.kind === RECIPE_SERVICE_KIND);
    assert.deepEqual(recipeCallsAfterStream, [], "413 recipe sent no request on stream.open");

    // Next: timeout failure auto-retries during resync(); 413 still does NOT retry.
    marasi.beforeRequest = ({ method }) => {
      if (method === "PUT") {
        throw unreachable("http://127.0.0.1:8080/documents/client/marasi-app", null, { timedOut: true });
      }
    };
    drawings.change(drawings.current().id, {
      scene: { elements: [{ id: "e2", type: "rectangle", isDeleted: false }], appState: {} },
    });
    await wait(550);
    assert.equal(drawings.current().saveError?.code, "timeout");

    marasi.beforeRequest = null;
    const callsBeforeResync = client.calls.length;
    await documents.resync();
    await wait(50);

    assert.equal(drawings.current().saveError, null, "timeout auto-retried during resync");
    assert.equal(drawings.current().dirty, false);
    assert.equal(recipes.current().saveError?.code, "document_too_large", "413 must not auto-retry on resync");
    const recipeCallsAfterResync = client.calls
      .slice(callsBeforeResync)
      .filter((c) => c.method === "POST" && c.body?.kind === RECIPE_SERVICE_KIND);
    assert.deepEqual(recipeCallsAfterResync, [], "413 recipe sent no write on resync");

    // Shrinking the recipe content clears the 413 error and saves normally.
    recipes.change(recipes.current().id, {
      operations: [{ op: "To Hex", args: [] }],
      inputs: ["small"],
      sources: [],
    });
    await wait(550);
    assert.equal(recipes.current().saveError, null);
    assert.equal(recipes.current().dirty, false);
    assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 });
  },
);

timed(
  "openCounts and pendingSaves distinguish clean saved, blank, pending, failed, conflicted, detached, and legacy 404 mode",
  async () => {
    const { marasi, documents, drawings, recipes } = setup();
    const saved = marasi.seed({
      kind: DRAWING_SERVICE_KIND,
      name: "Saved",
      body: { scene: { elements: [{ id: "s1", isDeleted: false }], appState: {} }, files: {}, attached: {} },
    });
    await documents.load();

    // Clean saved drawing + untouched blank recipe => 0 unsaved, false pending.
    assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 });
    assert.equal(get(documents.pendingSaves), false);

    // Editor pending buffer (e.g. Excalidraw 250ms debounce) flags pendingSaves without inflating openCounts.
    documents.setEditorPending("excalidraw", true);
    assert.equal(get(documents.pendingSaves), true);
    documents.setEditorPending("excalidraw", false);
    assert.equal(get(documents.pendingSaves), false);

    // Untouched new blank drawing is not counted.
    drawings.create();
    assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 });
    assert.equal(get(documents.pendingSaves), false);

    // Dirty debounced edit => counted in openCounts AND pendingSaves.
    await drawings.ensureLoaded(saved.id);
    drawings.change(saved.id, {
      scene: { elements: [{ id: "s2", isDeleted: false }], appState: {} },
    });
    assert.deepEqual(get(documents.openCounts), { drawing: 1, recipe: 0 });
    assert.equal(get(documents.pendingSaves), true);

    // After save completes => 0 unsaved, false pending.
    await wait(550);
    assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 });
    assert.equal(get(documents.pendingSaves), false);

    // Detached draft (remote delete while dirty) => counted in openCounts, NOT pendingSaves.
    drawings.change(saved.id, {
      scene: { elements: [{ id: "s3", isDeleted: false }], appState: {} },
    });
    documents.onDocumentDeleted({
      id: saved.id,
      owner_type: "client",
      owner_id: "marasi-app",
      kind: DRAWING_SERVICE_KIND,
    });
    assert.equal(get(drawings).items.find((d) => d.id === saved.id).detached, true);
    assert.deepEqual(get(documents.openCounts), { drawing: 1, recipe: 0 });
    assert.equal(get(documents.pendingSaves), false);

    // Legacy 404 memory mode: counts non-empty docs, never marks pendingSaves.
    const legacy = setup({ notFound: true });
    await legacy.documents.load();
    assert.equal(get(legacy.documents.mode), "memory");
    assert.deepEqual(get(legacy.documents.openCounts), { drawing: 0, recipe: 0 });
    assert.equal(get(legacy.documents.pendingSaves), false);

    legacy.recipes.change(legacy.recipes.current().id, {
      operations: [{ op: "From Base64", args: [] }],
      inputs: ["abc"],
    });
    assert.deepEqual(get(legacy.documents.openCounts), { drawing: 0, recipe: 1 });
    assert.equal(get(legacy.documents.pendingSaves), false);
  },
);

timed(
  "saveBeforeLeaving flushes editor buffers and pending saves, syncs Go reports, and clears counts before confirm",
  async () => {
    const { marasi, documents, drawings, recipes } = setup();
    await documents.load();

    const order = [];
    const goCounts = { drawing: 0, recipe: 0 };
    let goPending = false;
    documents.setReportSync(async () => {
      order.push("sync-go");
      Object.assign(goCounts, get(documents.openCounts));
      goPending = get(documents.pendingSaves);
    });

    // Simulate Excalidraw's 250 ms pending editor buffer not yet pushed to drawings.change().
    let editorBuffer = {
      id: drawings.current().id,
      scene: { elements: [{ id: "buffered-stroke", type: "rectangle", isDeleted: false }], appState: {} },
    };
    documents.setEditorPending("excalidraw", true);
    const unregisterExcalidraw = documents.registerFlushSource(() => {
      order.push("flush-excalidraw");
      if (editorBuffer) {
        const next = editorBuffer;
        editorBuffer = null;
        documents.setEditorPending("excalidraw", false);
        drawings.change(next.id, { scene: next.scene });
      }
    });

    // Simulate CyberChef async flush source.
    const unregisterChef = documents.registerFlushSource(async () => {
      order.push("flush-cyberchef");
      recipes.change(recipes.current().id, {
        operations: [{ op: "From Hex", args: [] }],
        inputs: ["6869"],
        sources: [],
      });
    });

    assert.equal(get(documents.pendingSaves), true);

    // Run leave flow: saveBeforeLeaving MUST complete and sync Go before confirmSwitch checks Go state.
    const result = await documents.saveBeforeLeaving({ timeoutMs: 2000 });
    order.push("confirm-switch");

    assert.equal(result.timedOut, false);
    assert.deepEqual(goCounts, { drawing: 0, recipe: 0 }, "Go sees 0 unsaved docs after leave flush");
    assert.equal(goPending, false, "Go sees pending=false after leave flush");
    assert.equal(marasi.docs.size, 2, "both buffered Drawing and Recipe were persisted");
    assert.ok(order.indexOf("flush-excalidraw") < order.indexOf("sync-go"));
    assert.ok(order.indexOf("flush-cyberchef") < order.indexOf("sync-go"));
    assert.ok(order.indexOf("sync-go") < order.indexOf("confirm-switch"));

    unregisterExcalidraw();
    unregisterChef();
  },
);

timed(
  "saveBeforeLeaving respects bounded timeout on hung saves and leaves unsaved counts intact",
  async () => {
    const { marasi, documents, drawings } = setup();
    await documents.load();

    const goSnapshots = [];
    documents.setReportSync(async () => {
      goSnapshots.push({
        counts: get(documents.openCounts),
        pending: get(documents.pendingSaves),
      });
    });

    const gate = marasi.holdNextWrite();
    drawings.change(drawings.current().id, {
      scene: { elements: [{ id: "hung-shape", type: "rectangle", isDeleted: false }], appState: {} },
    });

    const leavePromise = documents.saveBeforeLeaving({ timeoutMs: 1500 });
    await gate.entered;

    // Advance mock clock past the bounded timeout while the write is still stuck in flight.
    await wait(1600);
    const result = await leavePromise;

    assert.equal(result.timedOut, true);
    assert.deepEqual(get(documents.openCounts), { drawing: 1, recipe: 0 });
    assert.equal(get(documents.pendingSaves), true);
    assert.deepEqual(goSnapshots.at(-1), {
      counts: { drawing: 1, recipe: 0 },
      pending: true,
    });

    // Clean up held write.
    gate.release();
    await wait(50);
    assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 0 });
  },
);

timed(
  "saveBeforeLeaving does not auto-retry failed 413 documents and keeps them counted as unsaved",
  async () => {
    const { client, documents, recipes } = setup({ maxBodyBytes: 600 });
    await documents.load();

    recipes.change(recipes.current().id, {
      operations: Array.from({ length: 30 }, (_, i) => ({ op: `Op-${i}`, args: ["q".repeat(30)] })),
      inputs: ["x"],
      sources: [],
    });
    await wait(550);
    assert.equal(recipes.current().saveError?.code, "document_too_large");

    const callsBefore = client.calls.length;
    const result = await documents.saveBeforeLeaving({ timeoutMs: 2000 });
    assert.equal(result.timedOut, false);
    assert.equal(client.calls.length, callsBefore, "saveBeforeLeaving must not retry 413 errors");
    assert.deepEqual(get(documents.openCounts), { drawing: 0, recipe: 1 });
  },
);
