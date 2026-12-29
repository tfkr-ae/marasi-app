// Document attachment lifecycle for Drawings (pasted Excalidraw images) and
// CyberChef Recipes (large > 512 KiB input tabs).
//
// Keeps binary payloads out of Marasi's 5 MiB JSON Document bodies by uploading
// immutable Document attachments before PUT, hydrating them lazily on load,
// deduplicating large Recipe inputs by SHA-256 content hash, pruning
// unreferenced attachments after PUT succeeds, and copying attachments onto new
// Documents on Duplicate.
import { decodeBase64Bytes, decodeUtf8, encodeBase64Bytes, encodeUtf8 } from "../service/bytes.js";

/** Recipe inputs strictly larger than 512 KiB UTF-8 spill into Document attachments. */
export const RECIPE_INPUT_SPILL_BYTES = 512 * 1024;

const MIME_EXTENSIONS = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
});

export const isNotFound = (err) => err?.status === 404 || err?.code === "not_found";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Fallback(bytes) {
  const len = bytes.byteLength;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, "0")).join("");
}

/** Computes lowercase hex SHA-256 of `bytes` using WebCrypto with a pure-JS fallback. */
export async function sha256Hex(bytes) {
  if (globalThis.crypto?.subtle?.digest) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    const arr = new Uint8Array(digest);
    let hex = "";
    for (let i = 0; i < arr.length; i++) hex += arr[i].toString(16).padStart(2, "0");
    return hex;
  }
  return sha256Fallback(bytes);
}

function extensionForMime(mimeType) {
  const clean = String(mimeType ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return MIME_EXTENSIONS[clean] ?? "bin";
}

function safeFilenameStem(id) {
  const cleaned = String(id ?? "")
    .replace(/[/\\:\0-\x1f\x7f]+/g, "_")
    .trim();
  return cleaned || "image";
}

function decodeDataUrl(dataURL, fallbackMime) {
  const match = /^data:([^;,]*)(;[^,]*)?,(.*)$/s.exec(String(dataURL ?? ""));
  if (!match) {
    throw new Error("Invalid image dataURL");
  }
  const mimeType = fallbackMime || match[1] || "application/octet-stream";
  const params = match[2] ?? "";
  const payload = match[3] ?? "";
  const bytes = /;base64/i.test(params)
    ? decodeBase64Bytes(payload) ?? new Uint8Array(0)
    : encodeUtf8(decodeURIComponent(payload));
  return { mimeType, bytes };
}

export function nonDeletedElements(elements) {
  return Array.isArray(elements) ? elements.filter((el) => el && !el.isDeleted) : [];
}

function referencedFileIds(doc) {
  const ids = [];
  const seen = new Set();
  for (const el of nonDeletedElements(doc?.scene?.elements)) {
    if (typeof el.fileId === "string" && el.fileId.length > 0 && !seen.has(el.fileId)) {
      seen.add(el.fileId);
      ids.push(el.fileId);
    }
  }
  return ids;
}

export function persistedDrawingAppState(appState) {
  if (!appState || typeof appState !== "object") return {};
  return appState.viewBackgroundColor !== undefined
    ? { viewBackgroundColor: appState.viewBackgroundColor }
    : {};
}

/** Creates per-document mutable attachment tracking state. */
export function createAttachmentTracker() {
  return {
    /** Map<fileId, { attachmentId, mimeType, created }> */
    drawingFiles: new Map(),
    /** Map<sha256, { attachmentId, size }> */
    recipeInputsByHash: new Map(),
    /** Set<attachmentId> currently known to exist on this Document in Marasi. */
    knownAttachmentIds: new Set(),
  };
}

/**
 * Deterministic fingerprint of persisted-relevant content on `doc`, used by
 * `change()` to avoid dirtying/saving on no-op or viewport-only updates.
 */
export function contentFingerprint(kindName, doc, kind) {
  if (kindName === "drawing") {
    const elements = nonDeletedElements(doc?.scene?.elements);
    const appState = persistedDrawingAppState(doc?.scene?.appState);
    const files = doc?.files ?? {};
    const refFiles = {};
    for (const fileId of referencedFileIds(doc)) {
      const f = files[fileId];
      if (f) {
        refFiles[fileId] = {
          mimeType: f.mimeType ?? "",
          created: f.created ?? null,
          dataURL: f.dataURL ?? null,
          attachmentId: f.attachmentId ?? null,
        };
      }
    }
    return JSON.stringify({ scene: { elements, appState }, files: refFiles, attached: doc?.attached ?? {} });
  }
  return kind.toBody ? JSON.stringify(kind.toBody(doc)) : null;
}

/**
 * Returns whether saving `doc` requires uploading at least one new Document
 * attachment (and therefore requires the Document to exist in Marasi first).
 */
export function needsAttachmentUpload(kindName, doc, tracker) {
  if (kindName === "drawing") {
    const files = doc?.files ?? {};
    for (const fileId of referencedFileIds(doc)) {
      const existing = tracker.drawingFiles.get(fileId);
      if (existing && tracker.knownAttachmentIds.has(existing.attachmentId)) continue;
      const entry = files[fileId];
      if (entry && typeof entry.dataURL === "string" && entry.dataURL.length > 0) {
        return true;
      }
    }
    return false;
  }
  if (kindName === "recipe") {
    const inputs = Array.isArray(doc?.inputs) ? doc.inputs : [];
    for (const input of inputs) {
      if (typeof input === "string" && encodeUtf8(input).byteLength > RECIPE_INPUT_SPILL_BYTES) {
        return true;
      }
    }
    return false;
  }
  return false;
}

/**
 * Builds an initial `data_version: 1` JSON body suitable for `POST` before
 * uploading attachments on a brand-new Document (omits inline image dataURLs
 * and large > 512 KiB Recipe inputs).
 */
export function shellBodyForCreate(kindName, doc, kind) {
  if (kindName === "drawing") {
    return {
      scene: {
        elements: nonDeletedElements(doc?.scene?.elements),
        appState: persistedDrawingAppState(doc?.scene?.appState),
      },
      files: {},
      attached: doc?.attached ?? {},
    };
  }
  if (kindName === "recipe") {
    const inputs = Array.isArray(doc?.inputs) && doc.inputs.length ? doc.inputs : [""];
    return {
      operations: Array.isArray(doc?.operations) ? doc.operations : [],
      inputs: inputs.map((input) =>
        typeof input === "string" && encodeUtf8(input).byteLength <= RECIPE_INPUT_SPILL_BYTES ? input : "",
      ),
      sources: Array.isArray(doc?.sources) ? doc.sources : [],
      attached: doc?.attached ?? {},
    };
  }
  return kind.toBody ? kind.toBody(doc) : {};
}

/**
 * Uploads any unuploaded Document attachments referenced by `doc` onto `docId`
 * and builds the persisted JSON body referencing their `attachmentId`s.
 */
export async function preparePersistedBody(kindName, doc, kind, { docId, tracker, api, link, isLive }) {
  if (kindName === "drawing") {
    const files = doc?.files ?? {};
    const persistedFiles = {};
    const referencedAttachmentIds = new Set();

    for (const fileId of referencedFileIds(doc)) {
      const existing = tracker.drawingFiles.get(fileId);
      if (existing && tracker.knownAttachmentIds.has(existing.attachmentId)) {
        persistedFiles[fileId] = { ...existing };
        referencedAttachmentIds.add(existing.attachmentId);
        continue;
      }
      const entry = files[fileId];
      if (!entry) continue;
      if (typeof entry.dataURL === "string" && entry.dataURL.length > 0) {
        const { mimeType, bytes } = decodeDataUrl(entry.dataURL, entry.mimeType);
        const filename = `${safeFilenameStem(fileId)}.${extensionForMime(mimeType)}`;
        const created = await api.createAttachment(
          docId,
          { filename, contentType: mimeType, bytes },
          link,
        );
        if (isLive && !isLive()) return { stale: true };
        const descriptor = {
          attachmentId: created.id,
          mimeType,
          created: entry.created ?? Date.now(),
        };
        tracker.drawingFiles.set(fileId, descriptor);
        tracker.knownAttachmentIds.add(created.id);
        persistedFiles[fileId] = { ...descriptor };
        referencedAttachmentIds.add(created.id);
      } else if (typeof entry.attachmentId === "string") {
        const descriptor = {
          attachmentId: entry.attachmentId,
          mimeType: entry.mimeType ?? "application/octet-stream",
          created: entry.created ?? Date.now(),
        };
        tracker.drawingFiles.set(fileId, descriptor);
        tracker.knownAttachmentIds.add(entry.attachmentId);
        persistedFiles[fileId] = { ...descriptor };
        referencedAttachmentIds.add(entry.attachmentId);
      }
    }

    return {
      stale: false,
      body: {
        scene: {
          elements: nonDeletedElements(doc?.scene?.elements),
          appState: persistedDrawingAppState(doc?.scene?.appState),
        },
        files: persistedFiles,
        attached: doc?.attached ?? {},
      },
      referencedAttachmentIds,
    };
  }

  if (kindName === "recipe") {
    const rawInputs = Array.isArray(doc?.inputs) && doc.inputs.length ? doc.inputs : [""];
    const persistedInputs = [];
    const referencedAttachmentIds = new Set();

    for (const input of rawInputs) {
      if (typeof input !== "string") {
        persistedInputs.push("");
        continue;
      }
      const bytes = encodeUtf8(input);
      if (bytes.byteLength <= RECIPE_INPUT_SPILL_BYTES) {
        persistedInputs.push(input);
        continue;
      }
      const sha256 = await sha256Hex(bytes);
      if (isLive && !isLive()) return { stale: true };
      const existing = tracker.recipeInputsByHash.get(sha256);
      if (existing && tracker.knownAttachmentIds.has(existing.attachmentId)) {
        persistedInputs.push({
          attachmentId: existing.attachmentId,
          sha256,
          size: bytes.byteLength,
        });
        referencedAttachmentIds.add(existing.attachmentId);
        continue;
      }
      const filename = `input-${sha256.slice(0, 16)}.txt`;
      const created = await api.createAttachment(
        docId,
        { filename, contentType: "text/plain; charset=utf-8", bytes },
        link,
      );
      if (isLive && !isLive()) return { stale: true };
      tracker.recipeInputsByHash.set(sha256, { attachmentId: created.id, size: bytes.byteLength });
      tracker.knownAttachmentIds.add(created.id);
      persistedInputs.push({
        attachmentId: created.id,
        sha256,
        size: bytes.byteLength,
      });
      referencedAttachmentIds.add(created.id);
    }

    return {
      stale: false,
      body: {
        operations: Array.isArray(doc?.operations) ? doc.operations : [],
        inputs: persistedInputs,
        sources: Array.isArray(doc?.sources) ? doc.sources : [],
        attached: doc?.attached ?? {},
      },
      referencedAttachmentIds,
    };
  }

  return {
    stale: false,
    body: kind.toBody ? kind.toBody(doc) : {},
    referencedAttachmentIds: new Set(),
  };
}

/**
 * Hydrates a loaded Document body from Marasi by downloading any referenced
 * Document attachments and populating `tracker` with their known mappings.
 */
export async function hydratePersistedBody(kindName, body, kind, { docId, tracker, api, link, isLive }) {
  const parsed = kind.fromBody ? kind.fromBody(body) : {};

  if (kindName === "drawing") {
    const rawFiles = body?.files && typeof body.files === "object" ? body.files : {};
    const entries = Object.entries(rawFiles);
    const hydratedFiles = {};
    const nextDrawingFiles = new Map();
    const nextKnown = new Set();

    await Promise.all(
      entries.map(async ([fileId, desc]) => {
        if (!desc || typeof desc !== "object") return;
        if (typeof desc.attachmentId === "string") {
          const bytes = await api.getAttachmentContent(docId, desc.attachmentId, link);
          if (isLive && !isLive()) return;
          const mimeType = desc.mimeType || "application/octet-stream";
          const created = desc.created ?? Date.now();
          const dataURL = `data:${mimeType};base64,${encodeBase64Bytes(bytes)}`;
          hydratedFiles[fileId] = { id: fileId, mimeType, dataURL, created };
          nextDrawingFiles.set(fileId, { attachmentId: desc.attachmentId, mimeType, created });
          nextKnown.add(desc.attachmentId);
        } else if (typeof desc.dataURL === "string") {
          hydratedFiles[fileId] = { ...desc, id: desc.id ?? fileId };
        }
      }),
    );

    if (isLive && !isLive()) return { stale: true };
    tracker.drawingFiles = nextDrawingFiles;
    tracker.knownAttachmentIds = nextKnown;
    return { stale: false, fields: { ...parsed, files: hydratedFiles } };
  }

  if (kindName === "recipe") {
    const rawInputs = Array.isArray(body?.inputs) && body.inputs.length ? body.inputs : [""];
    const nextInputsByHash = new Map();
    const nextKnown = new Set();
    const uniqueAttIds = new Set();

    for (const entry of rawInputs) {
      if (entry && typeof entry === "object" && typeof entry.attachmentId === "string") {
        uniqueAttIds.add(entry.attachmentId);
      }
    }

    const downloaded = new Map();
    await Promise.all(
      [...uniqueAttIds].map(async (attId) => {
        const bytes = await api.getAttachmentContent(docId, attId, link);
        if (isLive && !isLive()) return;
        downloaded.set(attId, { bytes, text: decodeUtf8(bytes) });
      }),
    );
    if (isLive && !isLive()) return { stale: true };

    const hydratedInputs = [];
    for (const entry of rawInputs) {
      if (typeof entry === "string") {
        hydratedInputs.push(entry);
      } else if (entry && typeof entry === "object" && typeof entry.attachmentId === "string") {
        const got = downloaded.get(entry.attachmentId);
        if (!got) {
          hydratedInputs.push("");
          continue;
        }
        const sha256 =
          typeof entry.sha256 === "string" && entry.sha256 ? entry.sha256 : await sha256Hex(got.bytes);
        if (isLive && !isLive()) return { stale: true };
        nextInputsByHash.set(sha256, { attachmentId: entry.attachmentId, size: got.bytes.byteLength });
        nextKnown.add(entry.attachmentId);
        hydratedInputs.push(got.text);
      } else {
        hydratedInputs.push("");
      }
    }

    tracker.recipeInputsByHash = nextInputsByHash;
    tracker.knownAttachmentIds = nextKnown;
    return { stale: false, fields: { ...parsed, inputs: hydratedInputs } };
  }

  return { stale: false, fields: parsed };
}

/**
 * Creates a brand-new Document (`POST`) and, when `doc` references Drawing
 * images or spilled > 512 KiB Recipe inputs, uploads independent copies of
 * those attachments onto the new Document before `PUT`ting the complete body.
 * Used by Duplicate (and Save mine as a copy) so copies never share attachment
 * ownership with the original Document.
 */
export async function createDocumentWithAttachments(
  kindName,
  doc,
  kind,
  { name, tracker, api, link, isLive, onCreated = null, onAbandon = null },
) {
  const withAttachments = needsAttachmentUpload(kindName, doc, tracker);
  if (!withAttachments) {
    const prepared = await preparePersistedBody(kindName, doc, kind, {
      docId: null,
      tracker,
      api,
      link,
      isLive,
    });
    if (prepared.stale || (isLive && !isLive())) return { stale: true };
    const created = await api.create({ kind: kind.serviceKind, name, body: prepared.body }, link);
    onCreated?.(created.id);
    if (isLive && !isLive()) {
      onAbandon?.(created.id);
      await api.remove(created.id, link).catch(() => {});
      return { stale: true };
    }
    return { stale: false, document: created };
  }

  const created = await api.create(
    { kind: kind.serviceKind, name, body: shellBodyForCreate(kindName, doc, kind) },
    link,
  );
  onCreated?.(created.id);
  const cleanupShell = async () => {
    onAbandon?.(created.id);
    await api.remove(created.id, link).catch(() => {});
  };
  if (isLive && !isLive()) {
    await cleanupShell();
    return { stale: true };
  }
  try {
    const prepared = await preparePersistedBody(kindName, doc, kind, {
      docId: created.id,
      tracker,
      api,
      link,
      isLive,
    });
    if (prepared.stale || (isLive && !isLive())) {
      await cleanupShell();
      return { stale: true };
    }
    const updated = await api.update(
      created.id,
      { body: prepared.body, revision: created.revision },
      link,
    );
    if (isLive && !isLive()) return { stale: true };
    return { stale: false, document: updated };
  } catch (err) {
    await cleanupShell();
    throw err;
  }
}

/** Returns hydrated in-memory content fields for a freshly duplicated Document. */
export function duplicatedInMemoryFields(kindName, source, kind) {
  if (kindName === "drawing") {
    const keptFiles = {};
    const sourceFiles = source?.files ?? {};
    for (const fileId of referencedFileIds(source)) {
      if (sourceFiles[fileId]) keptFiles[fileId] = structuredClone(sourceFiles[fileId]);
    }
    return {
      scene: source?.scene
        ? {
            elements: structuredClone(nonDeletedElements(source.scene.elements)),
            appState: persistedDrawingAppState(source.scene.appState),
          }
        : null,
      files: keptFiles,
      attached: {},
    };
  }
  if (kindName === "recipe") {
    return {
      operations: structuredClone(Array.isArray(source?.operations) ? source.operations : []),
      inputs: Array.isArray(source?.inputs) && source.inputs.length ? [...source.inputs] : [""],
      sources: structuredClone(Array.isArray(source?.sources) ? source.sources : []),
      attached: {},
    };
  }
  return kind.fromBody ? kind.fromBody(kind.toBody ? kind.toBody({ ...source, attached: {} }) : {}) : {};
}

/**
 * Reconciles `tracker` against the server's authoritative attachment list for a
 * Document (used by Keep mine): forgets local mappings whose attachments were
 * already deleted on the server so `preparePersistedBody` re-uploads them, and
 * records remote-only attachments in `knownAttachmentIds` so pruning cleans
 * them up after `PUT` succeeds.
 */
export function syncTrackerWithServerAttachments(tracker, serverAttachments) {
  const serverIds = new Set((serverAttachments ?? []).map((att) => att.id));
  for (const [fileId, desc] of tracker.drawingFiles.entries()) {
    if (!serverIds.has(desc.attachmentId)) tracker.drawingFiles.delete(fileId);
  }
  for (const [hash, desc] of tracker.recipeInputsByHash.entries()) {
    if (!serverIds.has(desc.attachmentId)) tracker.recipeInputsByHash.delete(hash);
  }
  tracker.knownAttachmentIds = serverIds;
}

/**
 * Deletes any Document attachments on `docId` that are no longer referenced by
 * the just-saved body, and forgets their local mappings so Undo re-uploads cleanly.
 */
export async function pruneUnreferencedAttachments(docId, referencedAttachmentIds, tracker, api, link, isLive) {
  const staleIds = [...tracker.knownAttachmentIds].filter((attId) => !referencedAttachmentIds.has(attId));
  if (!staleIds.length) return;

  for (const attId of staleIds) {
    if (isLive && !isLive()) return;
    // Forget local mappings first so any Undo/re-add re-uploads cleanly.
    for (const [fileId, desc] of tracker.drawingFiles.entries()) {
      if (desc.attachmentId === attId) tracker.drawingFiles.delete(fileId);
    }
    for (const [hash, desc] of tracker.recipeInputsByHash.entries()) {
      if (desc.attachmentId === attId) tracker.recipeInputsByHash.delete(hash);
    }
    try {
      await api.deleteAttachment(docId, attId, link);
      tracker.knownAttachmentIds.delete(attId);
    } catch (err) {
      if (isNotFound(err)) {
        tracker.knownAttachmentIds.delete(attId);
      }
      // Best-effort cleanup after a successful PUT: keep in knownAttachmentIds
      // on transient failure so a later save retries deletion.
    }
  }
}
