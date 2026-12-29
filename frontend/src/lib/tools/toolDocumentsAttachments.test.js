import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { timed } from "../testTime.js";
import { decodeUtf8, encodeBase64Bytes } from "../service/bytes.js";
import { createToolDocumentsApi } from "../../stores/toolDocumentsApi.js";
import { RECIPE_INPUT_SPILL_BYTES } from "./documentAttachments.js";
import { createToolDocuments, drawingKind, recipeKind } from "./toolDocuments.js";
import {
  createFakeDocumentStore,
  MAX_ATTACHMENT_BYTES,
  MAX_DOCUMENT_BODY_BYTES,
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

function pngFile(fileId, bytes, created = 1700000000000) {
  return {
    id: fileId,
    mimeType: "image/png",
    dataURL: `data:image/png;base64,${encodeBase64Bytes(bytes)}`,
    created,
  };
}

timed("drawing images upload as raw Document attachments before PUT, stay out of JSON body, and hydrate on reopen", async () => {
  const { marasi, client, documents, drawings } = setupPersisted();
  await documents.load();

  const imgBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const deletedBytes = new Uint8Array([9, 8, 7, 6]);
  const localId = drawings.current().id;

  drawings.change(localId, {
    scene: {
      elements: [
        { id: "img-1", type: "image", fileId: "file-abc", isDeleted: false },
        { id: "img-gone", type: "image", fileId: "file-deleted", isDeleted: true },
      ],
      appState: { viewBackgroundColor: "#ffffff" },
    },
    files: {
      "file-abc": pngFile("file-abc", imgBytes, 1700000000111),
      "file-deleted": pngFile("file-deleted", deletedBytes, 1700000000222),
    },
  });
  await drawings.flush(localId);

  const savedId = drawings.current().id;
  const savedDoc = marasi.docs.get(savedId);
  assert.ok(savedDoc, "drawing was persisted");

  // Only the non-deleted image was uploaded as a raw binary attachment.
  const docAttachments = marasi.attachmentsOf(savedId);
  assert.equal(docAttachments.length, 1, "only non-deleted referenced image uploaded");
  assert.equal(docAttachments[0].filename, "file-abc.png");
  assert.equal(docAttachments[0].mime_type, "image/png");
  assert.deepEqual(docAttachments[0].bytes, imgBytes);

  // JSON body stores attachment descriptor, never inline base64 dataURL.
  assert.deepEqual(savedDoc.body.files, {
    "file-abc": {
      attachmentId: docAttachments[0].id,
      mimeType: "image/png",
      created: 1700000000111,
    },
  });
  assert.equal(JSON.stringify(savedDoc.body).includes("data:image/png"), false);

  // Attachment upload happened BEFORE the PUT referencing it.
  const uploadIdx = client.calls.findIndex(
    (c) => c.method === "POST" && c.path.endsWith(`/${savedId}/attachments`),
  );
  const putIdx = client.calls.findIndex((c) => c.method === "PUT" && c.path.endsWith(`/${savedId}`));
  assert.ok(uploadIdx >= 0 && putIdx > uploadIdx, "attachment POST preceded PUT");

  // Simulate project switch / restart: clear and reload, then open the drawing.
  documents.clear();
  await documents.load();
  const unloaded = get(drawings).items.find((d) => d.id === savedId);
  assert.equal(unloaded.loaded, false);

  const reloaded = await drawings.ensureLoaded(savedId);
  assert.equal(reloaded.loaded, true);
  assert.deepEqual(reloaded.files["file-abc"], {
    id: "file-abc",
    mimeType: "image/png",
    dataURL: `data:image/png;base64,${encodeBase64Bytes(imgBytes)}`,
    created: 1700000000111,
  });
  assert.equal("file-deleted" in reloaded.files, false);
});

timed("deleting an image prunes its attachment after PUT (not on failed PUT) and Undo re-uploads it cleanly", async () => {
  const { marasi, client, documents, drawings } = setupPersisted();
  await documents.load();

  const imgBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 10, 20, 30, 40]);
  const fileEntry = pngFile("file-undo", imgBytes, 1700000001000);
  const localId = drawings.current().id;

  drawings.change(localId, {
    scene: {
      elements: [{ id: "img-1", type: "image", fileId: "file-undo", isDeleted: false }],
      appState: {},
    },
    files: { "file-undo": fileEntry },
  });
  await drawings.flush(localId);

  const savedId = drawings.current().id;
  const firstAttId = marasi.attachmentsOf(savedId)[0].id;
  const uploadsAfterFirst = marasi.attachmentWrites.filter((w) => w.method === "POST").length;
  assert.equal(uploadsAfterFirst, 1);

  // Adding an unrelated shape must NOT re-upload the existing image.
  drawings.change(savedId, {
    scene: {
      elements: [
        { id: "img-1", type: "image", fileId: "file-undo", isDeleted: false },
        { id: "rect-1", type: "rectangle", isDeleted: false },
      ],
      appState: {},
    },
    files: { "file-undo": fileEntry },
  });
  await drawings.flush(savedId);
  assert.equal(
    marasi.attachmentWrites.filter((w) => w.method === "POST").length,
    1,
    "unchanged image is not re-uploaded on subsequent edits",
  );

  // Simulate a failed PUT (revision mismatch): attachment must NOT be pruned.
  const serverDoc = marasi.docs.get(savedId);
  const savedRev = serverDoc.revision;
  serverDoc.revision = savedRev + 1;
  drawings.change(savedId, {
    scene: {
      elements: [{ id: "rect-1", type: "rectangle", isDeleted: false }],
      appState: {},
    },
    // Excalidraw keeps deleted file bytes in memory for Undo.
    files: { "file-undo": fileEntry },
  });
  const failed = await drawings.flush(savedId);
  assert.equal(failed.ok, false);
  assert.equal(marasi.attachmentsOf(savedId).length, 1, "failed PUT must not prune attachment");

  // Resolve the 412 conflict with Keep mine: PUT succeeds and prunes AFTER PUT.
  const callCountBeforePrune = client.calls.length;
  const retried = await drawings.keepMine(savedId);
  assert.equal(retried.ok, true);
  assert.deepEqual(marasi.docs.get(savedId).body.files, {});
  assert.equal(marasi.attachmentsOf(savedId).length, 0, "unreferenced attachment pruned after PUT");

  const recentCalls = client.calls.slice(callCountBeforePrune);
  const putIdx = recentCalls.findIndex((c) => c.method === "PUT" && c.path.endsWith(`/${savedId}`));
  const delIdx = recentCalls.findIndex(
    (c) => c.method === "DELETE" && c.path.endsWith(`/${savedId}/attachments/${firstAttId}`),
  );
  assert.ok(putIdx >= 0 && delIdx > putIdx, "attachment DELETE ran strictly after PUT");

  // Researcher presses Undo in Excalidraw: element returns while files still holds dataURL.
  drawings.change(savedId, {
    scene: {
      elements: [
        { id: "rect-1", type: "rectangle", isDeleted: false },
        { id: "img-1", type: "image", fileId: "file-undo", isDeleted: false },
      ],
      appState: {},
    },
    files: { "file-undo": fileEntry },
  });
  await drawings.flush(savedId);

  const restoredAtts = marasi.attachmentsOf(savedId);
  assert.equal(restoredAtts.length, 1, "Undo re-uploaded the image as a fresh attachment");
  assert.notEqual(restoredAtts[0].id, firstAttId, "re-uploaded attachment has a new id");
  assert.deepEqual(restoredAtts[0].bytes, imgBytes);
  assert.equal(marasi.docs.get(savedId).body.files["file-undo"].attachmentId, restoredAtts[0].id);

  // Reloading after Undo restores the image cleanly.
  documents.clear();
  await documents.load();
  const reloaded = await drawings.ensureLoaded(savedId);
  assert.equal(reloaded.files["file-undo"].dataURL, fileEntry.dataURL);
});

timed("recipes keep <= 512 KiB inputs inline, spill > 512 KiB UTF-8 inputs deduplicated by hash, hydrate lazily, and prune after PUT", async () => {
  const { marasi, client, documents, recipes } = setupPersisted();
  await documents.load();

  const exactLimit = "a".repeat(RECIPE_INPUT_SPILL_BYTES); // 524,288 bytes -> inline
  const multiByteLarge = "é".repeat(270_000); // 270k chars, 540,000 UTF-8 bytes > 512 KiB -> spill
  const localId = recipes.current().id;

  // Step 1: exact 512 KiB boundary stays inline with zero attachments.
  recipes.change(localId, {
    operations: [{ op: "To Hex", args: [] }],
    inputs: [exactLimit],
    sources: [null],
  });
  await recipes.flush(localId);
  const savedId = recipes.current().id;
  assert.equal(marasi.attachmentsOf(savedId).length, 0, "exact 512 KiB input stays inline");
  assert.equal(marasi.docs.get(savedId).body.inputs[0], exactLimit);

  // Step 2: > 512 KiB multi-byte UTF-8 input spills to a text/plain; charset=utf-8 attachment.
  recipes.change(savedId, {
    operations: [{ op: "To Hex", args: [] }],
    inputs: [multiByteLarge, "small tab"],
    sources: [null, null],
  });
  await recipes.flush(savedId);

  const atts = marasi.attachmentsOf(savedId);
  assert.equal(atts.length, 1, "one spilled input attachment uploaded");
  assert.equal(atts[0].mime_type, "text/plain; charset=utf-8");
  assert.equal(atts[0].size, 540_000);
  assert.equal(decodeUtf8(atts[0].bytes), multiByteLarge);

  const persistedInputs = marasi.docs.get(savedId).body.inputs;
  assert.equal(typeof persistedInputs[0], "object");
  assert.equal(persistedInputs[0].attachmentId, atts[0].id);
  assert.equal(typeof persistedInputs[0].sha256, "string");
  assert.equal(persistedInputs[0].sha256.length, 64);
  assert.equal(persistedInputs[0].size, 540_000);
  assert.equal(persistedInputs[1], "small tab");

  // Step 3: editing operations or another tab or duplicating the same large input into another tab never re-uploads.
  const uploadsBefore = marasi.attachmentWrites.filter((w) => w.method === "POST").length;
  recipes.change(savedId, {
    operations: [
      { op: "To Hex", args: [] },
      { op: "From Hex", args: [] },
    ],
    inputs: [multiByteLarge, "edited small tab", multiByteLarge],
    sources: [null, null, null],
  });
  await recipes.flush(savedId);

  assert.equal(
    marasi.attachmentWrites.filter((w) => w.method === "POST").length,
    uploadsBefore,
    "content-hash deduplication avoids re-uploading unchanged or identical large inputs",
  );
  assert.equal(marasi.docs.get(savedId).body.inputs[0].attachmentId, atts[0].id);
  assert.equal(marasi.docs.get(savedId).body.inputs[2].attachmentId, atts[0].id);

  // Step 4: simulate restart/project switch -> lazy load downloads attachment and hydrates plain strings.
  documents.clear();
  await documents.load();
  const unloaded = get(recipes).items.find((r) => r.id === savedId);
  assert.equal(unloaded.loaded, false);
  const contentCallsBefore = client.calls.filter((c) => c.path.endsWith("/content")).length;

  const reloaded = await recipes.ensureLoaded(savedId);
  assert.equal(reloaded.inputs.length, 3);
  assert.equal(reloaded.inputs[0], multiByteLarge);
  assert.equal(reloaded.inputs[1], "edited small tab");
  assert.equal(reloaded.inputs[2], multiByteLarge);
  assert.equal(
    client.calls.filter((c) => c.path.endsWith("/content")).length - contentCallsBefore,
    1,
    "duplicate attachment references download once during hydration",
  );

  // Editing operations after reload still reuses the hydrated attachment without re-uploading.
  recipes.change(savedId, {
    operations: [{ op: "To Base64", args: [] }],
    inputs: reloaded.inputs,
    sources: reloaded.sources,
  });
  await recipes.flush(savedId);
  assert.equal(
    marasi.attachmentWrites.filter((w) => w.method === "POST").length,
    uploadsBefore,
    "post-reload operation edit does not re-upload hydrated large input",
  );

  // Step 5: shrink large inputs inline -> prunes unreferenced attachment after PUT.
  const callCountBeforePrune = client.calls.length;
  recipes.change(savedId, {
    operations: [{ op: "To Base64", args: [] }],
    inputs: ["tiny"],
    sources: [null],
  });
  await recipes.flush(savedId);

  assert.deepEqual(marasi.docs.get(savedId).body.inputs, ["tiny"]);
  assert.equal(marasi.attachmentsOf(savedId).length, 0, "unreferenced spilled input pruned after PUT");
  const recent = client.calls.slice(callCountBeforePrune);
  const putIdx = recent.findIndex((c) => c.method === "PUT" && c.path.endsWith(`/${savedId}`));
  const delIdx = recent.findIndex((c) => c.method === "DELETE" && c.path.endsWith(`/attachments/${atts[0].id}`));
  assert.ok(putIdx >= 0 && delIdx > putIdx, "attachment DELETE ran strictly after PUT");

  // Re-pasting the same large content after pruning re-uploads it cleanly.
  recipes.change(savedId, {
    operations: [{ op: "To Base64", args: [] }],
    inputs: [multiByteLarge],
    sources: [null],
  });
  await recipes.flush(savedId);
  assert.equal(marasi.attachmentsOf(savedId).length, 1);
  assert.notEqual(marasi.attachmentsOf(savedId)[0].id, atts[0].id);
});

timed("duplicating a Drawing with images (open or unloaded) copies its attachments so deleting the original never breaks the copy", async () => {
  const { marasi, documents, drawings } = setupPersisted();
  await documents.load();

  const imgBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 77, 88, 99, 111]);
  const fileEntry = pngFile("file-dup", imgBytes, 1700000002000);
  const localId = drawings.current().id;

  drawings.change(localId, {
    scene: {
      elements: [{ id: "img-1", type: "image", fileId: "file-dup", isDeleted: false }],
      appState: { viewBackgroundColor: "#fafafa" },
    },
    files: { "file-dup": fileEntry },
  });
  await drawings.flush(localId);
  const originalId = drawings.current().id;
  const originalAttId = marasi.attachmentsOf(originalId)[0].id;

  // Duplicate while open.
  const openCopy = await drawings.duplicate(originalId);
  const openCopyAtts = marasi.attachmentsOf(openCopy.id);
  assert.equal(openCopyAtts.length, 1, "open duplicate uploaded a copy of the image attachment");
  assert.notEqual(openCopyAtts[0].id, originalAttId, "copy has its own attachment id");
  assert.deepEqual(openCopyAtts[0].bytes, imgBytes);
  assert.equal(marasi.docs.get(openCopy.id).body.files["file-dup"].attachmentId, openCopyAtts[0].id);
  assert.equal(openCopy.files["file-dup"].dataURL, fileEntry.dataURL);

  // Reload so `originalId` is unopened/unloaded (openCopy has newer updated_at), then duplicate unopened original.
  documents.clear();
  await documents.load();
  assert.equal(get(drawings).items.find((d) => d.id === originalId).loaded, false);

  const unloadedCopy = await drawings.duplicate(originalId);
  const unloadedCopyAtts = marasi.attachmentsOf(unloadedCopy.id);
  assert.equal(unloadedCopyAtts.length, 1, "unloaded duplicate fetched and copied the image attachment");
  assert.notEqual(unloadedCopyAtts[0].id, originalAttId);
  assert.deepEqual(unloadedCopyAtts[0].bytes, imgBytes);

  // Delete original (cascades original's attachment); both copies still hydrate cleanly on reload.
  await drawings.remove(originalId);
  assert.equal(marasi.attachmentsOf(originalId).length, 0);

  documents.clear();
  await documents.load();
  const reloadedOpen = await drawings.ensureLoaded(openCopy.id);
  const reloadedUnloaded = await drawings.ensureLoaded(unloadedCopy.id);
  assert.equal(reloadedOpen.files["file-dup"].dataURL, fileEntry.dataURL);
  assert.equal(reloadedUnloaded.files["file-dup"].dataURL, fileEntry.dataURL);
});

timed("duplicating a Recipe with spilled > 512 KiB inputs (open or unloaded) copies its attachments independently", async () => {
  const { marasi, documents, recipes } = setupPersisted();
  await documents.load();

  const largeInput = "X".repeat(RECIPE_INPUT_SPILL_BYTES + 1024);
  const localId = recipes.current().id;

  // Brand-new blank recipe whose first edit already exceeds 512 KiB.
  recipes.change(localId, {
    operations: [{ op: "SHA2", args: ["256"] }],
    inputs: [largeInput, "inline"],
    sources: [null, null],
  });
  await recipes.flush(localId);
  const originalId = recipes.current().id;
  const originalAtts = marasi.attachmentsOf(originalId);
  assert.equal(originalAtts.length, 1, "new blank recipe with > 512 KiB input spilled via attachment");
  const originalAttId = originalAtts[0].id;

  // Duplicate while open.
  const openCopy = await recipes.duplicate(originalId);
  const openCopyAtts = marasi.attachmentsOf(openCopy.id);
  assert.equal(openCopyAtts.length, 1);
  assert.notEqual(openCopyAtts[0].id, originalAttId);
  assert.equal(marasi.docs.get(openCopy.id).body.inputs[0].attachmentId, openCopyAtts[0].id);
  assert.equal(openCopy.inputs[0], largeInput);

  // Reload so original is unloaded, then duplicate unloaded original.
  documents.clear();
  await documents.load();
  assert.equal(get(recipes).items.find((r) => r.id === originalId).loaded, false);

  const unloadedCopy = await recipes.duplicate(originalId);
  const unloadedCopyAtts = marasi.attachmentsOf(unloadedCopy.id);
  assert.equal(unloadedCopyAtts.length, 1);
  assert.notEqual(unloadedCopyAtts[0].id, originalAttId);

  // Delete original; both copies still hydrate cleanly.
  await recipes.remove(originalId);
  assert.equal(marasi.attachmentsOf(originalId).length, 0);

  documents.clear();
  await documents.load();
  const reloadedOpen = await recipes.ensureLoaded(openCopy.id);
  const reloadedUnloaded = await recipes.ensureLoaded(unloadedCopy.id);
  assert.equal(reloadedOpen.inputs[0], largeInput);
  assert.equal(reloadedOpen.inputs[1], "inline");
  assert.equal(reloadedUnloaded.inputs[0], largeInput);
  assert.equal(reloadedUnloaded.inputs[1], "inline");
});

timed("enforces 20 MiB attachment limit (413 attachment_too_large) and 5 MiB body limit (413 document_too_large), keeping content in memory until shrunk", async () => {
  assert.equal(MAX_ATTACHMENT_BYTES, 20 * 1024 * 1024);
  assert.equal(MAX_DOCUMENT_BODY_BYTES, 5 * 1024 * 1024);

  const { marasi, api, documents, drawings, recipes } = setupPersisted();
  await documents.load();

  // 1) Recipe spilled input > 20 MiB -> 413 attachment_too_large.
  const oversizedInput = "z".repeat(MAX_ATTACHMENT_BYTES + 1);
  const recipeLocalId = recipes.current().id;
  recipes.change(recipeLocalId, {
    operations: [{ op: "To Base64", args: [] }],
    inputs: [oversizedInput],
    sources: [null],
  });
  const attFail = await recipes.flush(recipeLocalId);
  assert.equal(attFail.ok, false);
  assert.equal(attFail.error.status, 413);
  assert.equal(attFail.error.code, "attachment_too_large");
  assert.equal(recipes.current().saveError.code, "attachment_too_large");
  assert.equal(recipes.current().dirty, true);
  assert.equal(recipes.current().inputs[0].length, MAX_ATTACHMENT_BYTES + 1, "oversized input kept in memory");
  assert.equal(get(documents.openCounts).recipe, 1, "failed save still counts as unsaved");

  // Shrinking below limit saves cleanly and lists the attachment via API.
  const okLarge = "z".repeat(RECIPE_INPUT_SPILL_BYTES + 100);
  recipes.change(recipes.current().id, {
    operations: [{ op: "To Base64", args: [] }],
    inputs: [okLarge],
    sources: [null],
  });
  const attOk = await recipes.flush(recipes.current().id);
  assert.equal(attOk.ok, true);
  assert.equal(recipes.current().saveError, null);
  const listed = await api.listAttachments(recipes.current().id);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].mimeType, "text/plain; charset=utf-8");

  // 2) Document JSON body > 5 MiB (many inline tabs each <= 512 KiB) -> 413 document_too_large.
  const tabChunk = "b".repeat(500 * 1024); // 500 KiB each (inline), 11 tabs = 5.5 MiB body
  const bigRecipe = recipes.create();
  recipes.change(bigRecipe.id, {
    operations: [],
    inputs: Array.from({ length: 11 }, () => tabChunk),
    sources: Array.from({ length: 11 }, () => null),
  });
  const bodyFail = await recipes.flush(bigRecipe.id);
  assert.equal(bodyFail.ok, false);
  assert.equal(bodyFail.error.status, 413);
  assert.equal(bodyFail.error.code, "document_too_large");
  assert.equal(recipes.current().saveError.code, "document_too_large");
  assert.equal(recipes.current().dirty, true);

  // 3) Drawing image > 20 MiB (using configurable store limit for instant test speed on base64).
  const smallCap = setupPersisted({ maxAttachmentBytes: 1024 });
  await smallCap.documents.load();
  const tooBigImg = new Uint8Array(1025).fill(0x42);
  const dId = smallCap.drawings.current().id;
  smallCap.drawings.change(dId, {
    scene: {
      elements: [{ id: "img-big", type: "image", fileId: "big-file", isDeleted: false }],
      appState: {},
    },
    files: { "big-file": pngFile("big-file", tooBigImg) },
  });
  const imgFail = await smallCap.drawings.flush(dId);
  assert.equal(imgFail.ok, false);
  assert.equal(imgFail.error.status, 413);
  assert.equal(imgFail.error.code, "attachment_too_large");
  assert.equal(smallCap.drawings.current().saveError.code, "attachment_too_large");
  assert.equal(marasi.docs.size >= 1, true);
  assert.equal(drawings.current().persisted, false);
});

timed("failed attachment upload on duplicate cleans up shell document and suppresses phantom tab and delete toast", async () => {
  const marasi = createFakeDocumentStore();
  const deletedEvents = [];
  const client = marasi.connect();
  const api = createToolDocumentsApi(client);
  const documents = createToolDocuments(
    { drawing: drawingKind, recipe: recipeKind },
    { api, onRemoteDeleted: (info) => deletedEvents.push(info) },
  );
  client.on("document.created", documents.onDocumentCreated);
  client.on("document.updated", documents.onDocumentUpdated);
  client.on("document.deleted", documents.onDocumentDeleted);

  await documents.load();
  const drawings = documents.kind("drawing");

  const imgBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  drawings.change(drawings.current().id, {
    scene: {
      elements: [{ id: "img-1", type: "image", fileId: "f1", isDeleted: false }],
      appState: {},
    },
    files: { f1: pngFile("f1", imgBytes) },
  });
  await drawings.flush(drawings.current().id);
  const origId = drawings.current().id;

  // Fail attachment upload during duplicate (with realistic async network latency on DELETE).
  marasi.maxAttachmentBytes = 2;
  marasi.writeDelayMs = 10;
  await assert.rejects(() => drawings.duplicate(origId));

  // Immediately after duplicate rejects, there must be NO phantom copy tab and NO bogus toast.
  assert.equal(get(drawings).items.length, 1, "no phantom copy tab leaked immediately after failure");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(marasi.docs.size, 1, "failed duplicate shell Document deleted from server");
  assert.equal(get(drawings).items.length, 1, "no phantom copy tab leaked");
  assert.equal(get(drawings).items[0].id, origId);
  assert.equal(deletedEvents.length, 0, "no bogus remote-deleted toast fired");
});

timed("first-save 413 attachment_too_large on blank tab deletes empty shell, suppresses echoes, keeps persisted: false, and saves cleanly after shrink", async () => {
  const marasi = createFakeDocumentStore({ maxAttachmentBytes: 256 });
  const deletedEvents = [];
  const client = marasi.connect();
  const api = createToolDocumentsApi(client);
  const documents = createToolDocuments(
    { drawing: drawingKind, recipe: recipeKind },
    { api, onRemoteDeleted: (info) => deletedEvents.push(info) },
  );
  client.on("document.created", documents.onDocumentCreated);
  client.on("document.updated", documents.onDocumentUpdated);
  client.on("document.deleted", documents.onDocumentDeleted);

  await documents.load();
  const drawings = documents.kind("drawing");
  const initialId = drawings.current().id;
  const initialKey = drawings.current().clientKey;

  const bigImg = new Uint8Array(400).fill(0x42);
  drawings.change(initialId, {
    scene: {
      elements: [{ id: "img-big", type: "image", fileId: "big-file", isDeleted: false }],
      appState: {},
    },
    files: { "big-file": pngFile("big-file", bigImg) },
  });

  const failed = await drawings.flush(initialId);
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, "attachment_too_large");

  // Shell doc must be deleted from server; local doc stays persisted: false with clientKey & content intact.
  assert.equal(marasi.docs.size, 0, "empty shell Document cleaned up on server");
  assert.equal(deletedEvents.length, 0, "no bogus remote-deleted toast fired");
  assert.equal(get(drawings).items.length, 1, "no phantom tab created");
  const afterFail = drawings.current();
  assert.equal(afterFail.persisted, false, "local tab reverted to persisted: false");
  assert.equal(afterFail.clientKey, initialKey, "clientKey preserved");
  assert.equal(afterFail.saveError.code, "attachment_too_large");
  assert.deepEqual(afterFail.scene.elements.map((e) => e.id), ["img-big"]);

  // Shrinking the image allows clean first save onto a new server Document.
  const smallImg = new Uint8Array(32).fill(0x11);
  drawings.change(afterFail.id, {
    scene: {
      elements: [{ id: "img-small", type: "image", fileId: "small-file", isDeleted: false }],
      appState: {},
    },
    files: { "small-file": pngFile("small-file", smallImg) },
  });
  const ok = await drawings.flush(afterFail.id);
  assert.equal(ok.ok, true);
  assert.equal(marasi.docs.size, 1);
  assert.equal(drawings.current().persisted, true);
  assert.equal(drawings.current().clientKey, initialKey);
  assert.equal(drawings.current().saveError, null);
  assert.equal(marasi.attachmentsOf(drawings.current().id).length, 1);
});
