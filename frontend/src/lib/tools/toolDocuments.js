// The tool pages' documents (GLOSSARY: Drawing, Recipe), backed by Marasi's
// project document store (/documents/client/marasi-app) with an automatic
// in-memory fallback for older API-level-1 services that answer 404.
//
// A kind describes one document type:
//   { serviceKind, noun, blank() → the kind's own fields, isEmpty(doc),
//     toBody(doc) → persisted JSON body, fromBody(body) → document fields }
// Every document has { id, clientKey, name, attached, persisted, loaded,
// loading, revision, createdAt, updatedAt, dirty, saving, saveError } beside
// those fields. `clientKey` is a stable local identity that never changes when
// a blank draft promotes to a server UUID, so mounted editors never remount.
import { derived, get, writable } from "svelte/store";
import { isSuperseded, serviceErrorMessage } from "../service/errors.js";
import { DOCUMENT_KINDS, toDocumentMeta } from "../../stores/toolDocumentsApi.js";
import {
  contentFingerprint,
  createAttachmentTracker,
  createDocumentWithAttachments,
  duplicatedInMemoryFields,
  hydratePersistedBody,
  isNotFound,
  needsAttachmentUpload,
  nonDeletedElements,
  persistedDrawingAppState,
  preparePersistedBody,
  pruneUnreferencedAttachments,
  shellBodyForCreate,
  syncTrackerWithServerAttachments,
} from "./documentAttachments.js";

const DEFAULT_AUTOSAVE_MS = 500;
const DEFAULT_LEAVE_MS = 2000;
const MAX_CONCURRENCY_RETRIES = 5;
const DOCUMENT_OWNER_TYPE = "client";
const DOCUMENT_OWNER_ID = "marasi-app";

const isConflict = (err) => err?.status === 412 || err?.code === "revision_conflict";

function formatLoadError(err) {
  if (!err) return null;
  const code = err?.code || (err?.status ? `http_${err.status}` : "load_failed");
  const transient = code === "unreachable" || code === "timeout";
  let message;
  if (code === "unreachable") {
    message = "Couldn't reach Marasi";
  } else if (code === "timeout") {
    message = "Load timed out";
  } else {
    message = serviceErrorMessage(err, "Couldn't load");
  }
  return { code, message, transient };
}

/**
 * Formats a save or attachment-upload failure into a quiet, human-readable
 * structured error `{ code, message, transient }`. Transient errors
 * (`unreachable`, `timeout`) auto-retry on `stream.open` and `resync()`;
 * non-transient refusals (such as 413 size limits) wait until content changes
 * or the user clicks Retry.
 */
export function formatSaveError(kindName, err) {
  if (!err) return null;
  if (
    typeof err === "object" &&
    typeof err.code === "string" &&
    typeof err.message === "string" &&
    typeof err.transient === "boolean"
  ) {
    return err;
  }
  const code = err?.code || (err?.status ? `http_${err.status}` : "save_failed");
  const transient = code === "unreachable" || code === "timeout";
  let message;
  if (code === "unreachable") {
    message = "Couldn't reach Marasi";
  } else if (code === "timeout") {
    message = "Save timed out";
  } else if (code === "attachment_too_large") {
    message = kindName === "drawing" ? "Image exceeds 20 MiB limit" : "Input exceeds 20 MiB limit";
  } else if (code === "document_too_large") {
    message = kindName === "drawing" ? "Drawing exceeds 5 MiB limit" : "Recipe exceeds 5 MiB limit";
  } else {
    message = serviceErrorMessage(err, "Couldn't save");
  }
  return { code, message, transient };
}

function extractViewport(appState) {
  if (!appState || typeof appState !== "object") return null;
  const vp = {};
  if (appState.scrollX !== undefined) vp.scrollX = appState.scrollX;
  if (appState.scrollY !== undefined) vp.scrollY = appState.scrollY;
  if (appState.zoom !== undefined) vp.zoom = appState.zoom;
  return Object.keys(vp).length ? vp : null;
}

export const drawingKind = {
  serviceKind: DOCUMENT_KINDS.drawing,
  noun: "Drawing",
  blank: () => ({ scene: null, files: {} }),
  isEmpty: (doc) => !doc.scene?.elements?.some((element) => !element.isDeleted),
  toBody: (doc) => ({
    scene: {
      elements: nonDeletedElements(doc.scene?.elements),
      appState: persistedDrawingAppState(doc.scene?.appState),
    },
    files: doc.files ?? {},
    attached: doc.attached ?? {},
  }),
  fromBody: (body) => ({
    scene: body?.scene
      ? {
          elements: nonDeletedElements(body.scene.elements),
          appState: persistedDrawingAppState(body.scene.appState),
        }
      : null,
    files: body?.files ?? {},
    attached: body?.attached ?? {},
  }),
  normalizeFields(fields) {
    if (!fields) return { fields, viewport: null };
    const next = "files" in fields && fields.files ? { ...fields, files: { ...fields.files } } : fields;
    if (!("scene" in next) || !next.scene) return { fields: next, viewport: null };
    const viewport = extractViewport(next.scene.appState);
    const scene = {
      elements: nonDeletedElements(next.scene.elements),
      appState: persistedDrawingAppState(next.scene.appState),
    };
    return { fields: { ...next, scene }, viewport };
  },
};

// A Recipe keeps CyberChef's operations (its recipe config), its input tabs,
// and parallel `sources` (cyberchef/send.js), never its output.
export const recipeKind = {
  serviceKind: DOCUMENT_KINDS.recipe,
  noun: "Recipe",
  blank: () => ({ operations: [], inputs: [""] }),
  isEmpty: (doc) => !doc.operations?.length && !(doc.inputs ?? []).some((input) => input.length),
  toBody: (doc) => ({
    operations: Array.isArray(doc.operations) ? doc.operations : [],
    inputs: Array.isArray(doc.inputs) && doc.inputs.length ? doc.inputs : [""],
    sources: Array.isArray(doc.sources) ? doc.sources : [],
    attached: doc.attached ?? {},
  }),
  fromBody: (body) => ({
    operations: Array.isArray(body?.operations) ? body.operations : [],
    inputs: Array.isArray(body?.inputs) && body.inputs.length ? body.inputs : [""],
    sources: Array.isArray(body?.sources) ? body.sources : [],
    attached: body?.attached ?? {},
  }),
};

function compareCreatedAsc(a, b) {
  if (a.createdAt && !b.createdAt) return -1;
  if (!a.createdAt && b.createdAt) return 1;
  if (a.createdAt && b.createdAt) {
    const byCreated = a.createdAt.localeCompare(b.createdAt);
    if (byCreated !== 0) return byCreated;
  }
  return String(a.id).localeCompare(String(b.id));
}

function pickMostRecentlyUpdated(items) {
  if (!items.length) return null;
  let best = items[0];
  for (let i = 1; i < items.length; i++) {
    const item = items[i];
    const byUpdated = (item.updatedAt ?? "").localeCompare(best.updatedAt ?? "");
    if (byUpdated > 0) {
      best = item;
    } else if (byUpdated === 0) {
      const byCreated = (item.createdAt ?? "").localeCompare(best.createdAt ?? "");
      if (byCreated > 0) best = item;
    }
  }
  return best.id;
}

function maxBlankNumber(items, noun) {
  const pattern = new RegExp(`^${noun} (\\d+)$`);
  let max = 0;
  for (const item of items) {
    const match = pattern.exec(item.name ?? "");
    if (match) {
      const n = Number(match[1]);
      if (n > max) max = n;
    }
  }
  return max;
}

function hasAttached(doc) {
  return Object.keys(doc?.attached ?? {}).length > 0;
}

/**
 * Decides how to delete `id` from `documents`, loading an unopened document's
 * body on demand first so `attached` Artifacts and `isEmpty` are accurate.
 * Returns `{ action: "none" | "artifacts" | "delete" | "confirm", doc }`.
 */
export async function planDeleteDocument(documents, id, isEmpty) {
  let doc = documents.find
    ? documents.find(id)
    : (() => {
        const resolved = documents.resolveId?.(id) ?? id;
        return get(documents).items.find((d) => d.id === resolved || d.clientKey === id) ?? null;
      })();
  if (!doc) return { action: "none", doc: null };
  if (doc.loaded === false && documents.ensureLoaded) {
    const project = documents.bind?.();
    doc = await documents.ensureLoaded(doc.id);
    if (!doc || (project && !project.live())) return { action: "none", doc: null };
  }
  if (hasAttached(doc)) return { action: "artifacts", doc };
  if (isEmpty(doc)) return { action: "delete", doc };
  return { action: "confirm", doc };
}

function createCollection(
  kindName,
  kind,
  { newId, newKey, api, getMode, autosaveMs, notifyRemoteDeleted, notifyRemoteRenamed },
) {
  const blankDocument = (number) => {
    const id = newId(kindName);
    const clientKey = newKey(kindName);
    return {
      id,
      clientKey,
      name: `${kind.noun} ${number}`,
      attached: {},
      persisted: false,
      loaded: true,
      loading: false,
      loadError: null,
      revision: null,
      remoteVersion: 0,
      createdAt: null,
      updatedAt: null,
      dirty: false,
      saving: false,
      conflict: null,
      detached: false,
      saveError: null,
      ...kind.blank(),
    };
  };

  const fromMeta = (meta) => ({
    id: meta.id,
    clientKey: newKey(kindName),
    name: meta.name,
    attached: {},
    persisted: true,
    loaded: false,
    loading: false,
    loadError: null,
    revision: meta.revision ?? 1,
    remoteVersion: 0,
    createdAt: meta.createdAt ?? null,
    updatedAt: meta.updatedAt ?? null,
    dirty: false,
    saving: false,
    conflict: null,
    detached: false,
    saveError: null,
    ...kind.blank(),
  });

  const fresh = () => {
    const first = blankDocument(1);
    return { items: [first], openId: first.id, made: 1 };
  };

  const store = writable(fresh());
  // Bumped whenever another project's documents replace these.
  let epoch = 0;
  // Maps promoted local ids (and clientKeys) -> current doc id.
  const aliases = new Map();
  // Local-only viewport state (scrollX/scrollY/zoom), keyed by clientKey.
  const viewports = new Map();
  // Per-document async runtime state, keyed by clientKey.
  const runtimes = new Map();
  // Echo-suppression tracking for this client's own POST/DELETE mutations.
  let inFlightCreates = 0;
  const deferredCreates = [];
  const seenCreatedIds = new Set();
  const localDeletingIds = new Set();

  const runtimeFor = (clientKey, doc = null) => {
    let rt = runtimes.get(clientKey);
    if (!rt) {
      rt = {
        timer: null,
        inFlight: null,
        inFlightWrite: null,
        loadingPromise: null,
        reloadingPromise: null,
        desiredRevision: 0,
        version: 0,
        savedVersion: 0,
        dirtyContent: false,
        dirtyName: false,
        previousNameBeforeRename: null,
        flushRequested: false,
        deleted: false,
        attachments: createAttachmentTracker(),
        lastSerializedBody: doc ? contentFingerprint(kindName, doc, kind) : null,
      };
      runtimes.set(clientKey, rt);
    }
    return rt;
  };

  const clearTimer = (rt) => {
    if (rt && rt.timer !== null) {
      clearTimeout(rt.timer);
      rt.timer = null;
    }
  };

  const cancelAllTimers = () => {
    for (const rt of runtimes.values()) clearTimer(rt);
  };

  const resolveId = (id) => {
    if (id == null) return id;
    let cur = id;
    const seen = new Set();
    while (aliases.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = aliases.get(cur);
    }
    return cur;
  };

  const findDoc = (id, state = get(store)) => {
    const resolved = resolveId(id);
    const items = state?.items ?? [];
    return items.find((d) => d.id === resolved || d.clientKey === id) ?? null;
  };

  const findByKey = (clientKey) => get(store).items.find((d) => d.clientKey === clientKey) ?? null;

  const replaceByKey = (clientKey, fn) =>
    store.update((state) => ({
      ...state,
      items: state.items.map((doc) => (doc.clientKey === clientKey ? fn(doc) : doc)),
    }));

  const isPersistedMode = () => Boolean(api) && getMode() === "persisted";

  const isDirtyDoc = (doc) => {
    if (!doc) return false;
    const rt = runtimes.get(doc.clientKey);
    return Boolean(
      doc.dirty ||
        doc.saving ||
        doc.saveError ||
        doc.conflict ||
        doc.detached ||
        (rt && (rt.version > rt.savedVersion || rt.dirtyContent || rt.dirtyName || rt.inFlightWrite)),
    );
  };

  const removeLocalDocument = (clientKey, docId, { createBlankIfEmpty = true } = {}) => {
    const rt = runtimes.get(clientKey);
    clearTimer(rt);
    if (rt) rt.deleted = true;
    viewports.delete(clientKey);
    runtimes.delete(clientKey);
    store.update((state) => {
      const index = state.items.findIndex((d) => d.clientKey === clientKey);
      if (index === -1) return state;
      const items = state.items.filter((d) => d.clientKey !== clientKey);
      if (!items.length) {
        if (!createBlankIfEmpty) return { ...state, items };
        const next = blankDocument(state.made + 1);
        return { items: [next], openId: next.id, made: state.made + 1 };
      }
      const openId =
        state.openId === docId ? items[Math.min(index, items.length - 1)].id : state.openId;
      return { ...state, items, openId };
    });
  };

  const stripDeferredCreate = (id) => {
    for (let i = deferredCreates.length - 1; i >= 0; i--) {
      if (deferredCreates[i].meta.id === id) deferredCreates.splice(i, 1);
    }
  };

  const markCreated = (id) => {
    seenCreatedIds.add(id);
    stripDeferredCreate(id);
  };

  const markAbandoned = (id) => {
    seenCreatedIds.add(id);
    stripDeferredCreate(id);
    localDeletingIds.add(id);
  };

  async function withTrackedCreate(boundEpoch, fn) {
    inFlightCreates++;
    try {
      return await fn({ onCreated: markCreated, onAbandon: markAbandoned });
    } finally {
      inFlightCreates = Math.max(0, inFlightCreates - 1);
      flushDeferredCreates(boundEpoch);
    }
  }

  const isUntouchedSoleBlank = (state) => {
    if (state.items.length !== 1) return false;
    const only = state.items[0];
    return !only.persisted && !isDirtyDoc(only) && kind.isEmpty(only) && !hasAttached(only);
  };

  const applyRemoteCreated = (meta) => {
    if (!isPersistedMode() || !meta?.id) return;
    if (seenCreatedIds.has(meta.id) || localDeletingIds.has(meta.id)) return;
    if (get(store).items.some((d) => d.id === meta.id)) return;

    const made = fromMeta(meta);
    store.update((state) => {
      if (state.items.some((d) => d.id === meta.id)) return state;
      if (isUntouchedSoleBlank(state)) {
        const replaced = state.items[0];
        clearTimer(runtimes.get(replaced.clientKey));
        viewports.delete(replaced.clientKey);
        runtimes.delete(replaced.clientKey);
        return {
          items: [made],
          openId: made.id,
          made: Math.max(state.made, maxBlankNumber([made], kind.noun)),
        };
      }
      const items = [...state.items, made].sort(compareCreatedAsc);
      return {
        ...state,
        items,
        made: Math.max(state.made, items.length, maxBlankNumber(items, kind.noun)),
      };
    });
  };

  const flushDeferredCreates = (boundEpoch) => {
    if (inFlightCreates > 0 || boundEpoch !== epoch) return;
    while (deferredCreates.length) {
      const entry = deferredCreates.shift();
      if (entry.epoch !== epoch) continue;
      applyRemoteCreated(entry.meta);
    }
  };

  async function ensureLoaded(id) {
    const doc = findDoc(id);
    if (!doc) return null;
    if (doc.loaded || !doc.persisted || !isPersistedMode()) return doc;
    const rt = runtimeFor(doc.clientKey, doc);
    if (rt.loadingPromise) return rt.loadingPromise;

    const boundEpoch = epoch;
    const link = api.bind?.();
    replaceByKey(doc.clientKey, (d) => ({ ...d, loading: true, loadError: null }));

    const task = (async () => {
      const isLive = () => boundEpoch === epoch && (!link || link.live());
      try {
        while (true) {
          const current = findByKey(doc.clientKey);
          if (!current || !isLive()) return null;
          const full = await api.get(current.id, link);
          if (!isLive()) return null;
          const hydrated = await hydratePersistedBody(kindName, full.body, kind, {
            docId: current.id,
            tracker: rt.attachments,
            api,
            link,
            isLive,
          });
          if (hydrated.stale || !isLive()) return null;
          const latest = findByKey(doc.clientKey);
          if (!latest) return null;
          if (isDirtyDoc(latest)) {
            replaceByKey(doc.clientKey, (d) => ({ ...d, loading: false, loadError: null }));
            return latest;
          }
          let updated = null;
          replaceByKey(doc.clientKey, (d) => {
            updated = {
              ...d,
              name: full.name,
              revision: full.revision,
              createdAt: full.createdAt,
              updatedAt: full.updatedAt,
              ...hydrated.fields,
              loaded: true,
              loading: false,
              loadError: null,
            };
            return updated;
          });
          if (updated) {
            rt.lastSerializedBody = contentFingerprint(kindName, updated, kind);
            rt.savedVersion = rt.version;
            rt.previousNameBeforeRename = null;
          }
          if ((rt.desiredRevision ?? 0) > full.revision) continue;
          return updated;
        }
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) return null;
        replaceByKey(doc.clientKey, (d) => ({
          ...d,
          loading: false,
          loadError: formatLoadError(err),
        }));
        throw err;
      } finally {
        if (rt.loadingPromise === task) rt.loadingPromise = null;
      }
    })();

    rt.loadingPromise = task;
    return task;
  }

  function reloadCleanOpen(clientKey, targetRevision = 0) {
    const doc = findByKey(clientKey);
    if (!doc || !doc.persisted || !isPersistedMode()) return Promise.resolve(null);
    const rt = runtimeFor(clientKey, doc);
    rt.desiredRevision = Math.max(rt.desiredRevision ?? 0, targetRevision ?? 0);
    if (rt.reloadingPromise) return rt.reloadingPromise;

    const boundEpoch = epoch;
    const link = api.bind?.();

    const task = (async () => {
      const isLive = () => boundEpoch === epoch && (!link || link.live());
      try {
        while (true) {
          const current = findByKey(clientKey);
          if (!current || !isLive()) return null;
          if (isDirtyDoc(current) || get(store).openId !== current.id) return null;

          const full = await api.get(current.id, link);
          if (!isLive()) return null;
          const hydrated = await hydratePersistedBody(kindName, full.body, kind, {
            docId: current.id,
            tracker: rt.attachments,
            api,
            link,
            isLive,
          });
          if (hydrated.stale || !isLive()) return null;
          const latest = findByKey(clientKey);
          if (!latest || isDirtyDoc(latest)) return null;

          if (latest.revision != null && full.revision < latest.revision) {
            if ((rt.desiredRevision ?? 0) > full.revision) continue;
            return latest;
          }

          let updated = null;
          replaceByKey(clientKey, (d) => {
            updated = {
              ...d,
              name: full.name,
              revision: full.revision,
              createdAt: full.createdAt,
              updatedAt: full.updatedAt,
              ...hydrated.fields,
              loaded: true,
              loading: false,
              loadError: null,
              remoteVersion: (d.remoteVersion ?? 0) + 1,
            };
            return updated;
          });
          if (updated) {
            rt.lastSerializedBody = contentFingerprint(kindName, updated, kind);
            rt.savedVersion = rt.version;
            rt.previousNameBeforeRename = null;
          }
          if ((rt.desiredRevision ?? 0) > full.revision) continue;
          return updated;
        }
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) return null;
        return null;
      } finally {
        if (rt.reloadingPromise === task) rt.reloadingPromise = null;
      }
    })();

    rt.reloadingPromise = task;
    return task;
  }

  const isPausedDoc = (doc) => Boolean(doc?.conflict || doc?.detached);

  const enterConflict = (clientKey, serverRevision = null) => {
    const rt = runtimes.get(clientKey);
    clearTimer(rt);
    if (rt) {
      rt.flushRequested = false;
      rt.previousNameBeforeRename = null;
    }
    replaceByKey(clientKey, (d) => {
      if (d.detached) return d;
      const prevRev = d.conflict?.serverRevision ?? null;
      const nextRev =
        serverRevision != null && prevRev != null
          ? Math.max(prevRev, serverRevision)
          : (serverRevision ?? prevRev);
      return {
        ...d,
        conflict: { serverRevision: nextRev },
        saving: false,
        saveError: null,
        dirty: true,
      };
    });
  };

  const enterDetached = (clientKey) => {
    const rt = runtimes.get(clientKey);
    clearTimer(rt);
    if (rt) {
      rt.flushRequested = false;
      rt.previousNameBeforeRename = null;
    }
    replaceByKey(clientKey, (d) => ({
      ...d,
      detached: true,
      conflict: null,
      saving: false,
      saveError: null,
      dirty: true,
    }));
  };

  function scheduleSave(clientKey, { immediate = false } = {}) {
    if (!isPersistedMode()) return Promise.resolve({ ok: true });
    const doc = findByKey(clientKey);
    if (isPausedDoc(doc)) {
      const rt = runtimes.get(clientKey);
      clearTimer(rt);
      if (rt) rt.flushRequested = false;
      return Promise.resolve({
        ok: false,
        conflict: Boolean(doc.conflict),
        detached: Boolean(doc.detached),
      });
    }
    const rt = runtimeFor(clientKey);
    clearTimer(rt);
    if (rt.inFlight) {
      if (immediate) rt.flushRequested = true;
      return rt.inFlight.then(() => {
        const after = findByKey(clientKey);
        if (isPausedDoc(after)) {
          return {
            ok: false,
            conflict: Boolean(after.conflict),
            detached: Boolean(after.detached),
          };
        }
        if (immediate && rt.version > rt.savedVersion && !rt.deleted) {
          return scheduleSave(clientKey, { immediate: true });
        }
        return { ok: !after?.saveError };
      });
    }
    if (immediate) {
      return runSave(clientKey);
    }
    rt.timer = setTimeout(() => {
      rt.timer = null;
      runSave(clientKey);
    }, autosaveMs);
    return Promise.resolve({ ok: true });
  }

  function runSave(clientKey) {
    if (!isPersistedMode()) return Promise.resolve({ ok: true });
    const rt = runtimeFor(clientKey);
    if (rt.inFlight) return rt.inFlight;

    const boundEpoch = epoch;
    const link = api.bind?.();

    const task = (async () => {
      const isLive = () => boundEpoch === epoch && (!link || link.live());
      try {
        while (rt.version > rt.savedVersion && !rt.deleted) {
          if (!isLive()) return { ok: true, stale: true };
          const doc = findByKey(clientKey);
          if (!doc) return { ok: true };
          if (isPausedDoc(doc)) {
            return {
              ok: false,
              conflict: Boolean(doc.conflict),
              detached: Boolean(doc.detached),
            };
          }

          const targetVersion = rt.version;
          const sendName = rt.dirtyName;
          const sendContent = rt.dirtyContent;

          replaceByKey(clientKey, (d) => ({ ...d, saving: true }));

          let pendingPrune = null;

          if (!doc.persisted) {
            const oldId = doc.id;
            const withAttachments = needsAttachmentUpload(kindName, doc, rt.attachments);
            const initialBody = withAttachments
              ? shellBodyForCreate(kindName, doc, kind)
              : (
                  await preparePersistedBody(kindName, doc, kind, {
                    docId: null,
                    tracker: rt.attachments,
                    api,
                    link,
                    isLive,
                  })
                ).body;
            if (!isLive()) return { ok: true, stale: true };

            const createResult = await withTrackedCreate(boundEpoch, async ({ onCreated, onAbandon }) => {
              const created = await api.create(
                { kind: kind.serviceKind, name: doc.name, body: initialBody },
                link,
              );
              onCreated(created.id);
              const abandonShell = async () => {
                onAbandon(created.id);
                await api.remove(created.id, link).catch(() => {});
              };
              if (!isLive()) {
                await abandonShell();
                return { stale: true };
              }
              if (rt.deleted) {
                await abandonShell();
                return { deleted: true };
              }

              let finalMeta = created;
              let pruneTask = null;
              if (withAttachments) {
                try {
                  const prepared = await preparePersistedBody(kindName, doc, kind, {
                    docId: created.id,
                    tracker: rt.attachments,
                    api,
                    link,
                    isLive,
                  });
                  if (prepared.stale || !isLive()) {
                    rt.attachments = createAttachmentTracker();
                    await abandonShell();
                    return { stale: true };
                  }
                  if (rt.deleted) {
                    rt.attachments = createAttachmentTracker();
                    await abandonShell();
                    return { deleted: true };
                  }
                  rt.inFlightWrite = {
                    expectedRevision: created.revision != null ? created.revision + 1 : null,
                  };
                  let updated;
                  try {
                    updated = await api.update(
                      created.id,
                      { body: prepared.body, revision: created.revision },
                      link,
                    );
                  } finally {
                    rt.inFlightWrite = null;
                  }
                  if (!isLive()) return { stale: true };
                  if (rt.deleted) {
                    await abandonShell();
                    return { deleted: true };
                  }
                  finalMeta = updated;
                  pruneTask = {
                    docId: created.id,
                    referencedAttachmentIds: prepared.referencedAttachmentIds,
                  };
                } catch (err) {
                  rt.attachments = createAttachmentTracker();
                  await abandonShell();
                  throw err;
                }
              }

              aliases.set(oldId, created.id);
              aliases.set(clientKey, created.id);
              rt.savedVersion = targetVersion;
              const caughtUp = rt.version === rt.savedVersion;
              if (caughtUp) {
                rt.dirtyContent = false;
                rt.dirtyName = false;
                rt.flushRequested = false;
              }
              rt.previousNameBeforeRename = null;
              store.update((state) => ({
                ...state,
                openId: state.openId === oldId ? created.id : state.openId,
                items: state.items.map((d) =>
                  d.clientKey === clientKey
                    ? {
                        ...d,
                        id: created.id,
                        persisted: true,
                        revision: finalMeta.revision,
                        createdAt: created.createdAt,
                        updatedAt: finalMeta.updatedAt,
                        dirty: !caughtUp,
                        saving: false,
                        saveError: null,
                        conflict: null,
                      }
                    : d,
                ),
              }));
              return { ok: true, pruneTask };
            });

            if (createResult?.stale) return { ok: true, stale: true };
            if (createResult?.deleted) return { ok: true };
            pendingPrune = createResult?.pruneTask ?? null;
          } else if (sendName && !sendContent) {
            const desiredName = doc.name;
            const previousName = rt.previousNameBeforeRename;
            let baseRevision = doc.revision;
            let remoteRenamed = false;

            try {
              for (let attempt = 0; attempt <= MAX_CONCURRENCY_RETRIES; attempt++) {
                rt.inFlightWrite = {
                  expectedRevision: baseRevision != null ? baseRevision + 1 : null,
                  kind: "rename",
                };
                try {
                  const meta = await api.rename(doc.id, desiredName, { revision: baseRevision }, link);
                  if (!isLive()) return { ok: true, stale: true };
                  rt.previousNameBeforeRename = null;
                  rt.savedVersion = targetVersion;
                  const caughtUp = rt.version === rt.savedVersion;
                  if (caughtUp) {
                    rt.dirtyContent = false;
                    rt.dirtyName = false;
                    rt.flushRequested = false;
                  }
                  replaceByKey(clientKey, (d) => ({
                    ...d,
                    name: meta.name,
                    revision: meta.revision,
                    updatedAt: meta.updatedAt,
                    conflict: null,
                    dirty: !caughtUp,
                    saving: false,
                    saveError: null,
                  }));
                  break;
                } catch (err) {
                  if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) {
                    return { ok: true, stale: true };
                  }
                  if (isNotFound(err)) {
                    enterDetached(clientKey);
                    return { ok: false, detached: true, error: err };
                  }
                  if (!isConflict(err)) throw err;

                  // Clean rename hit 412: keep inFlightWrite active during recovery GET/hydrate.
                  const latest = await api.get(doc.id, link);
                  if (!isLive()) return { ok: true, stale: true };

                  const latestDoc = findByKey(clientKey);
                  if (!latestDoc) return { ok: true };

                  const remoteNameChanged = previousName != null && latest.name !== previousName;
                  const isOpenLoaded = latestDoc.loaded && get(store).openId === latestDoc.id;

                  if (remoteNameChanged) {
                    let hydratedFields = null;
                    if (isOpenLoaded) {
                      const hydrated = await hydratePersistedBody(kindName, latest.body, kind, {
                        docId: latestDoc.id,
                        tracker: rt.attachments,
                        api,
                        link,
                        isLive,
                      });
                      if (hydrated.stale || !isLive()) return { ok: true, stale: true };
                      hydratedFields = hydrated.fields;
                    }
                    let adopted = null;
                    replaceByKey(clientKey, (d) => {
                      adopted = {
                        ...d,
                        name: latest.name,
                        revision: latest.revision,
                        createdAt: latest.createdAt ?? d.createdAt,
                        updatedAt: latest.updatedAt ?? d.updatedAt,
                        ...(hydratedFields
                          ? {
                              ...hydratedFields,
                              loaded: true,
                              remoteVersion: (d.remoteVersion ?? 0) + 1,
                            }
                          : d.loaded
                            ? { loaded: false }
                            : {}),
                        dirty: false,
                        saving: false,
                        conflict: null,
                        saveError: null,
                      };
                      return adopted;
                    });
                    rt.previousNameBeforeRename = null;
                    rt.dirtyName = false;
                    rt.savedVersion = targetVersion;
                    rt.flushRequested = false;
                    rt.desiredRevision = latest.revision;
                    if (adopted && hydratedFields) {
                      rt.lastSerializedBody = contentFingerprint(kindName, adopted, kind);
                    } else if (latestDoc.loaded) {
                      rt.lastSerializedBody = null;
                    }
                    notifyRemoteRenamed({
                      kind: kindName,
                      id: latestDoc.id,
                      name: latest.name,
                      previousName,
                      attemptedName: desiredName,
                      message: `${latest.name} was renamed on another client`,
                    });
                    remoteRenamed = true;
                    break;
                  }

                  // Remote name is unchanged (remote only edited body).
                  if (rt.dirtyContent || attempt === MAX_CONCURRENCY_RETRIES) {
                    enterConflict(clientKey, latest.revision);
                    return { ok: false, conflict: true, error: err };
                  }

                  let hydratedFields = null;
                  if (isOpenLoaded) {
                    const hydrated = await hydratePersistedBody(kindName, latest.body, kind, {
                      docId: latestDoc.id,
                      tracker: rt.attachments,
                      api,
                      link,
                      isLive,
                    });
                    if (hydrated.stale || !isLive()) return { ok: true, stale: true };
                    hydratedFields = hydrated.fields;
                  }
                  if (rt.dirtyContent) {
                    enterConflict(clientKey, latest.revision);
                    return { ok: false, conflict: true, error: err };
                  }

                  let synced = null;
                  replaceByKey(clientKey, (d) => {
                    synced = {
                      ...d,
                      revision: latest.revision,
                      createdAt: latest.createdAt ?? d.createdAt,
                      updatedAt: latest.updatedAt ?? d.updatedAt,
                      ...(hydratedFields
                        ? {
                            ...hydratedFields,
                            loaded: true,
                            remoteVersion: (d.remoteVersion ?? 0) + 1,
                          }
                        : d.loaded
                          ? { loaded: false }
                          : {}),
                    };
                    return synced;
                  });
                  rt.desiredRevision = latest.revision;
                  if (synced && hydratedFields) {
                    rt.lastSerializedBody = contentFingerprint(kindName, synced, kind);
                  } else if (latestDoc.loaded) {
                    rt.lastSerializedBody = null;
                  }
                  baseRevision = latest.revision;
                }
              }
            } finally {
              rt.inFlightWrite = null;
            }

            if (remoteRenamed) {
              if (rt.version > rt.savedVersion && !rt.deleted) {
                replaceByKey(clientKey, (d) => ({ ...d, dirty: true }));
                scheduleSave(clientKey, { immediate: false });
              }
              return { ok: false, remoteRenamed: true };
            }
          } else {
            const prepared = await preparePersistedBody(kindName, doc, kind, {
              docId: doc.id,
              tracker: rt.attachments,
              api,
              link,
              isLive,
            });
            if (prepared.stale || !isLive()) return { ok: true, stale: true };
            if (rt.deleted) return { ok: true };
            const baseRevision = doc.revision;
            rt.inFlightWrite = { expectedRevision: baseRevision != null ? baseRevision + 1 : null };
            let updated;
            try {
              updated = await api.update(
                doc.id,
                { body: prepared.body, ...(sendName ? { name: doc.name } : {}), revision: baseRevision },
                link,
              );
            } finally {
              rt.inFlightWrite = null;
            }
            if (!isLive()) return { ok: true, stale: true };
            if (sendName) rt.previousNameBeforeRename = null;
            rt.savedVersion = targetVersion;
            const caughtUp = rt.version === rt.savedVersion;
            if (caughtUp) {
              rt.dirtyContent = false;
              rt.dirtyName = false;
              rt.flushRequested = false;
            }
            replaceByKey(clientKey, (d) => ({
              ...d,
              revision: updated.revision,
              updatedAt: updated.updatedAt,
              dirty: !caughtUp,
              saving: false,
              saveError: null,
              conflict: null,
            }));
            pendingPrune = {
              docId: doc.id,
              referencedAttachmentIds: prepared.referencedAttachmentIds,
            };
          }

          if (pendingPrune) {
            await pruneUnreferencedAttachments(
              pendingPrune.docId,
              pendingPrune.referencedAttachmentIds,
              rt.attachments,
              api,
              link,
              isLive,
            );
            if (!isLive()) return { ok: true, stale: true };
          }

          const afterCommit = findByKey(clientKey);
          if (!afterCommit || isPausedDoc(afterCommit)) {
            return afterCommit
              ? { ok: false, conflict: Boolean(afterCommit.conflict), detached: Boolean(afterCommit.detached) }
              : { ok: true };
          }

          if (rt.version === rt.savedVersion) {
            return { ok: true };
          }

          // More edits arrived while this write (or pruning) was in flight.
          if (rt.flushRequested) {
            continue;
          }
          replaceByKey(clientKey, (d) => ({ ...d, dirty: true, saving: false }));
          clearTimer(rt);
          rt.timer = setTimeout(() => {
            rt.timer = null;
            runSave(clientKey);
          }, autosaveMs);
          return { ok: true };
        }
        return { ok: true };
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) {
          return { ok: true, stale: true };
        }
        flushDeferredCreates(boundEpoch);
        rt.flushRequested = false;
        if (isConflict(err)) {
          enterConflict(clientKey, err?.body?.revision ?? null);
          return { ok: false, conflict: true, error: err };
        }
        if (isNotFound(err)) {
          enterDetached(clientKey);
          return { ok: false, detached: true, error: err };
        }
        const formatted = formatSaveError(kindName, err);
        replaceByKey(clientKey, (d) => ({ ...d, saving: false, saveError: formatted, dirty: true }));
        return { ok: false, error: err };
      } finally {
        if (rt.inFlight === task) rt.inFlight = null;
      }
    })();

    rt.inFlight = task;
    return task;
  }

  async function flush(id) {
    const doc = findDoc(id);
    if (!doc || !isPersistedMode()) return { ok: true };
    if (isPausedDoc(doc)) {
      return { ok: false, conflict: Boolean(doc.conflict), detached: Boolean(doc.detached) };
    }
    if (doc.saveError) {
      return { ok: false, error: doc.saveError };
    }
    const rt = runtimeFor(doc.clientKey, doc);
    clearTimer(rt);
    if (rt.inFlight || rt.version > rt.savedVersion) {
      return scheduleSave(doc.clientKey, { immediate: true });
    }
    return { ok: true };
  }

  async function retrySave(id) {
    const doc = findDoc(id);
    if (!doc || !isPersistedMode()) return { ok: true };
    if (isPausedDoc(doc)) {
      return { ok: false, conflict: Boolean(doc.conflict), detached: Boolean(doc.detached) };
    }
    const rt = runtimeFor(doc.clientKey, doc);
    if (!doc.saveError && !doc.dirty && !rt.inFlight && rt.version <= rt.savedVersion) {
      return { ok: true };
    }
    if (rt.version <= rt.savedVersion) {
      rt.version = rt.savedVersion + 1;
      rt.dirtyContent = true;
    }
    replaceByKey(doc.clientKey, (d) => ({ ...d, dirty: true, saveError: null }));
    return scheduleSave(doc.clientKey, { immediate: true });
  }

  async function retryTransient() {
    if (!isPersistedMode()) return;
    const { items } = get(store);
    const targets = items.filter((doc) => !isPausedDoc(doc) && doc.saveError?.transient === true);
    if (!targets.length) return;
    await Promise.all(targets.map((doc) => retrySave(doc.id)));
  }

  async function flushAll() {
    if (!isPersistedMode()) return;
    const { items } = get(store);
    await Promise.all(items.map((doc) => flush(doc.id)));
  }

  async function keepMine(id) {
    const doc = findDoc(id);
    if (!doc || !doc.conflict || !isPersistedMode()) return { ok: false };
    const clientKey = doc.clientKey;
    const rt = runtimeFor(clientKey, doc);
    if (rt.inFlight) await rt.inFlight;

    const boundEpoch = epoch;
    const link = api.bind?.();
    const isLive = () => boundEpoch === epoch && (!link || link.live());

    const task = (async () => {
      try {
        const startDoc = findByKey(clientKey);
        if (!startDoc || !startDoc.conflict || !isLive()) return { ok: false };
        replaceByKey(clientKey, (d) => ({ ...d, saving: true, saveError: null }));

        const [latest, serverAttachments] = await Promise.all([
          api.get(startDoc.id, link),
          api.listAttachments ? api.listAttachments(startDoc.id, link) : Promise.resolve([]),
        ]);
        if (!isLive()) return { ok: true, stale: true };

        syncTrackerWithServerAttachments(rt.attachments, serverAttachments);

        const current = findByKey(clientKey);
        if (!current || !isLive()) return { ok: true, stale: true };
        const targetVersion = rt.version;
        const prepared = await preparePersistedBody(kindName, current, kind, {
          docId: current.id,
          tracker: rt.attachments,
          api,
          link,
          isLive,
        });
        if (prepared.stale || !isLive()) return { ok: true, stale: true };

        const includeName = rt.dirtyName || current.name !== latest.name;
        rt.inFlightWrite = {
          expectedRevision: latest.revision != null ? latest.revision + 1 : null,
          kind: "update",
        };
        let updated;
        try {
          updated = await api.update(
            current.id,
            {
              body: prepared.body,
              ...(includeName ? { name: current.name } : {}),
              revision: latest.revision,
            },
            link,
          );
        } catch (err) {
          rt.inFlightWrite = null;
          throw err;
        }
        if (!isLive()) {
          rt.inFlightWrite = null;
          return { ok: true, stale: true };
        }
        rt.inFlightWrite = null;
        if (includeName) rt.previousNameBeforeRename = null;

        rt.savedVersion = targetVersion;
        const caughtUp = rt.version === rt.savedVersion;
        if (caughtUp) {
          rt.dirtyContent = false;
          rt.dirtyName = false;
          rt.flushRequested = false;
        }
        replaceByKey(clientKey, (d) => ({
          ...d,
          name: updated.name,
          revision: updated.revision,
          updatedAt: updated.updatedAt,
          conflict: null,
          detached: false,
          saving: false,
          saveError: null,
          dirty: !caughtUp,
        }));

        await pruneUnreferencedAttachments(
          current.id,
          prepared.referencedAttachmentIds,
          rt.attachments,
          api,
          link,
          isLive,
        );
        if (!isLive()) return { ok: true, stale: true };

        const after = findByKey(clientKey);
        if (after && !after.conflict && !after.detached && rt.version > rt.savedVersion) {
          replaceByKey(clientKey, (d) => ({ ...d, dirty: true }));
          scheduleSave(clientKey, { immediate: false });
        }
        return { ok: true };
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) {
          return { ok: true, stale: true };
        }
        if (isConflict(err)) {
          enterConflict(clientKey, err?.body?.revision ?? null);
          return { ok: false, conflict: true, error: err };
        }
        if (isNotFound(err)) {
          enterDetached(clientKey);
          return { ok: false, detached: true, error: err };
        }
        const formatted = formatSaveError(kindName, err);
        replaceByKey(clientKey, (d) => ({ ...d, saving: false, saveError: formatted }));
        return { ok: false, error: err };
      } finally {
        if (rt.inFlight === task) rt.inFlight = null;
      }
    })();

    rt.inFlight = task;
    return task;
  }

  async function loadTheirs(id) {
    const doc = findDoc(id);
    if (!doc || !doc.conflict || !isPersistedMode()) return { ok: false };
    const clientKey = doc.clientKey;
    const rt = runtimeFor(clientKey, doc);
    if (rt.inFlight) await rt.inFlight;

    const boundEpoch = epoch;
    const link = api.bind?.();
    const isLive = () => boundEpoch === epoch && (!link || link.live());

    const task = (async () => {
      try {
        const startDoc = findByKey(clientKey);
        if (!startDoc || !startDoc.conflict || !isLive()) return { ok: false };
        replaceByKey(clientKey, (d) => ({ ...d, saving: true, saveError: null }));

        const full = await api.get(startDoc.id, link);
        if (!isLive()) return { ok: true, stale: true };
        const hydrated = await hydratePersistedBody(kindName, full.body, kind, {
          docId: startDoc.id,
          tracker: rt.attachments,
          api,
          link,
          isLive,
        });
        if (hydrated.stale || !isLive()) return { ok: true, stale: true };

        clearTimer(rt);
        let updated = null;
        replaceByKey(clientKey, (d) => {
          updated = {
            ...d,
            name: full.name,
            revision: full.revision,
            createdAt: full.createdAt,
            updatedAt: full.updatedAt,
            ...hydrated.fields,
            loaded: true,
            loading: false,
            dirty: false,
            saving: false,
            conflict: null,
            detached: false,
            saveError: null,
            remoteVersion: (d.remoteVersion ?? 0) + 1,
          };
          return updated;
        });
        if (updated) {
          rt.lastSerializedBody = contentFingerprint(kindName, updated, kind);
          rt.savedVersion = rt.version;
          rt.dirtyContent = false;
          rt.dirtyName = false;
          rt.previousNameBeforeRename = null;
          rt.flushRequested = false;
          rt.desiredRevision = full.revision;
        }
        return { ok: true, document: updated };
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) {
          return { ok: true, stale: true };
        }
        if (isNotFound(err)) {
          enterDetached(clientKey);
          return { ok: false, detached: true, error: err };
        }
        const formatted = formatSaveError(kindName, err);
        replaceByKey(clientKey, (d) => ({ ...d, saving: false, saveError: formatted }));
        return { ok: false, error: err };
      } finally {
        if (rt.inFlight === task) rt.inFlight = null;
      }
    })();

    rt.inFlight = task;
    return task;
  }

  async function saveMineAsCopy(id) {
    const doc = findDoc(id);
    if (!doc || !doc.conflict || !isPersistedMode()) return { ok: false };
    const clientKey = doc.clientKey;
    const rt = runtimeFor(clientKey, doc);
    if (rt.inFlight) await rt.inFlight;

    const boundEpoch = epoch;
    const link = api.bind?.();
    const isLive = () => boundEpoch === epoch && (!link || link.live());

    const task = (async () => {
      try {
        const startDoc = findByKey(clientKey);
        if (!startDoc || !startDoc.conflict || !isLive()) return { ok: false };
        replaceByKey(clientKey, (d) => ({ ...d, saving: true, saveError: null }));

        const copySource = { ...startDoc, attached: {} };
        const copyTracker = createAttachmentTracker();
        const copyName = `${startDoc.name} (copy)`;
        const createdCopy = await withTrackedCreate(boundEpoch, async ({ onCreated, onAbandon }) => {
          const res = await createDocumentWithAttachments(kindName, copySource, kind, {
            name: copyName,
            tracker: copyTracker,
            api,
            link,
            isLive,
            onCreated,
            onAbandon,
          });
          if (res.stale || !isLive()) return { stale: true };

          const fields = duplicatedInMemoryFields(kindName, copySource, kind);
          const made = {
            ...fromMeta(res.document),
            ...fields,
            attached: {},
            loaded: true,
            loading: false,
          };
          const copyRt = runtimeFor(made.clientKey, made);
          copyRt.attachments = copyTracker;
          copyRt.lastSerializedBody = contentFingerprint(kindName, made, kind);

          store.update((state) => {
            const items = [...state.items, made].sort(compareCreatedAsc);
            return { ...state, items, openId: made.id, made: Math.max(state.made, items.length) };
          });
          return { stale: false, made };
        });
        if (createdCopy.stale || !isLive()) return { ok: true, stale: true };
        const made = createdCopy.made;

        // Reload the original document to the server's latest revision and clear its conflict.
        try {
          const full = await api.get(startDoc.id, link);
          if (!isLive()) return { ok: true, stale: true };
          const hydrated = await hydratePersistedBody(kindName, full.body, kind, {
            docId: startDoc.id,
            tracker: rt.attachments,
            api,
            link,
            isLive,
          });
          if (hydrated.stale || !isLive()) return { ok: true, stale: true };
          clearTimer(rt);
          let reloaded = null;
          replaceByKey(clientKey, (d) => {
            reloaded = {
              ...d,
              name: full.name,
              revision: full.revision,
              createdAt: full.createdAt,
              updatedAt: full.updatedAt,
              ...hydrated.fields,
              loaded: true,
              loading: false,
              dirty: false,
              saving: false,
              conflict: null,
              detached: false,
              saveError: null,
              remoteVersion: (d.remoteVersion ?? 0) + 1,
            };
            return reloaded;
          });
          if (reloaded) {
            rt.lastSerializedBody = contentFingerprint(kindName, reloaded, kind);
            rt.savedVersion = rt.version;
            rt.dirtyContent = false;
            rt.dirtyName = false;
            rt.flushRequested = false;
            rt.desiredRevision = full.revision;
          }
        } catch (reloadErr) {
          if (boundEpoch !== epoch || isSuperseded(reloadErr) || (link && !link.live())) {
            return { ok: true, stale: true };
          }
          if (isNotFound(reloadErr)) {
            // Original was deleted on server after copy was already created: drop it cleanly.
            removeLocalDocument(clientKey, startDoc.id, { createBlankIfEmpty: false });
          } else {
            clearTimer(rt);
            rt.lastSerializedBody = null;
            rt.savedVersion = rt.version;
            rt.dirtyContent = false;
            rt.dirtyName = false;
            rt.flushRequested = false;
            replaceByKey(clientKey, (d) => ({
              ...d,
              loaded: false,
              dirty: false,
              saving: false,
              conflict: null,
              saveError: null,
            }));
          }
        }

        return { ok: true, copy: made };
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) {
          return { ok: true, stale: true };
        }
        const formatted = formatSaveError(kindName, err);
        replaceByKey(clientKey, (d) => ({ ...d, saving: false, saveError: formatted }));
        return { ok: false, error: err };
      } finally {
        if (rt.inFlight === task) rt.inFlight = null;
      }
    })();

    rt.inFlight = task;
    return task;
  }

  async function setAttached(id, key, entry) {
    const doc = findDoc(id);
    if (!doc) return { ok: false };
    const clientKey = doc.clientKey;
    const rt = runtimeFor(clientKey, doc);
    const applyLocalAttached = (target) => ({
      ...target,
      attached: { ...(target.attached ?? {}), [key]: entry },
    });

    if (!isPersistedMode()) {
      let nextDoc = null;
      replaceByKey(clientKey, (d) => {
        nextDoc = applyLocalAttached(d);
        return nextDoc;
      });
      if (nextDoc) rt.lastSerializedBody = contentFingerprint(kindName, nextDoc, kind);
      return { ok: true };
    }

    if (isPausedDoc(doc)) {
      let nextDoc = null;
      replaceByKey(clientKey, (d) => {
        nextDoc = applyLocalAttached(d);
        return nextDoc;
      });
      if (nextDoc) rt.lastSerializedBody = contentFingerprint(kindName, nextDoc, kind);
      rt.version++;
      return {
        ok: false,
        conflict: Boolean(doc.conflict),
        detached: Boolean(doc.detached),
      };
    }

    if (!doc.persisted) {
      let nextDoc = null;
      replaceByKey(clientKey, (d) => {
        nextDoc = { ...applyLocalAttached(d), dirty: true, saveError: null };
        return nextDoc;
      });
      if (nextDoc) rt.lastSerializedBody = contentFingerprint(kindName, nextDoc, kind);
      rt.version++;
      rt.dirtyContent = true;
      return scheduleSave(clientKey, { immediate: true });
    }

    if (rt.inFlight) await rt.inFlight;
    const currentAfterWait = findByKey(clientKey);
    if (!currentAfterWait) return { ok: false };
    if (isPausedDoc(currentAfterWait)) {
      let nextDoc = null;
      replaceByKey(clientKey, (d) => {
        nextDoc = applyLocalAttached(d);
        return nextDoc;
      });
      if (nextDoc) rt.lastSerializedBody = contentFingerprint(kindName, nextDoc, kind);
      rt.version++;
      return {
        ok: false,
        conflict: Boolean(currentAfterWait.conflict),
        detached: Boolean(currentAfterWait.detached),
      };
    }

    const hasLocalEdits = Boolean(
      currentAfterWait.dirty ||
        rt.version > rt.savedVersion ||
        rt.dirtyContent ||
        rt.dirtyName,
    );
    if (hasLocalEdits) {
      let nextDoc = null;
      replaceByKey(clientKey, (d) => {
        nextDoc = { ...applyLocalAttached(d), dirty: true, saveError: null };
        return nextDoc;
      });
      if (nextDoc) rt.lastSerializedBody = contentFingerprint(kindName, nextDoc, kind);
      rt.version++;
      rt.dirtyContent = true;
      return scheduleSave(clientKey, { immediate: true });
    }

    // Clean persisted Document: attach immediately and silently merge on 412.
    const boundEpoch = epoch;
    const link = api.bind?.();
    const isLive = () => boundEpoch === epoch && (!link || link.live());

    if (!currentAfterWait.loaded) {
      const loaded = await ensureLoaded(currentAfterWait.id);
      if (!loaded || !isLive()) return { ok: true, stale: true };
    }
    const startVersion = rt.version;

    const task = (async () => {
      try {
        let current = findByKey(clientKey);
        if (!current || !isLive()) return { ok: true, stale: true };
        replaceByKey(clientKey, (d) => ({
          ...applyLocalAttached(d),
          saving: true,
          saveError: null,
        }));
        current = findByKey(clientKey);
        if (!current || !isLive()) return { ok: true, stale: true };
        rt.lastSerializedBody = contentFingerprint(kindName, current, kind);

        try {
          for (let attempt = 0; attempt <= MAX_CONCURRENCY_RETRIES; attempt++) {
            current = findByKey(clientKey);
            if (!current || !isLive()) return { ok: true, stale: true };
            const baseRevision = current.revision;
            rt.inFlightWrite = {
              expectedRevision: baseRevision != null ? baseRevision + 1 : null,
              kind: "attach",
            };
            const prepared = await preparePersistedBody(kindName, current, kind, {
              docId: current.id,
              tracker: rt.attachments,
              api,
              link,
              isLive,
            });
            if (prepared.stale || !isLive()) return { ok: true, stale: true };

            try {
              const updated = await api.update(
                current.id,
                { body: prepared.body, revision: baseRevision },
                link,
              );
              if (!isLive()) return { ok: true, stale: true };
              replaceByKey(clientKey, (d) => ({
                ...d,
                revision: updated.revision,
                updatedAt: updated.updatedAt,
                conflict: null,
                saving: false,
                saveError: null,
                dirty: rt.version > startVersion,
              }));
              if (rt.version > startVersion) {
                scheduleSave(clientKey, { immediate: false });
              }
              return { ok: true };
            } catch (err) {
              if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) {
                return { ok: true, stale: true };
              }
              if (isNotFound(err)) {
                enterDetached(clientKey);
                return { ok: false, detached: true, error: err };
              }
              if (!isConflict(err)) throw err;

              // If local edits arrived while attaching, or retries exhausted, enter conflict preserving attached[key].
              if (
                rt.version > startVersion ||
                rt.dirtyContent ||
                rt.dirtyName ||
                attempt === MAX_CONCURRENCY_RETRIES
              ) {
                enterConflict(clientKey, err?.body?.revision ?? null);
                return { ok: false, conflict: true, error: err };
              }

              // Silently re-read latest server state (keeping inFlightWrite active), hydrate, merge attached[key], and retry PUT.
              const latest = await api.get(current.id, link);
              if (!isLive()) return { ok: true, stale: true };
              const hydrated = await hydratePersistedBody(kindName, latest.body, kind, {
                docId: current.id,
                tracker: rt.attachments,
                api,
                link,
                isLive,
              });
              if (hydrated.stale || !isLive()) return { ok: true, stale: true };

              if (rt.version > startVersion || rt.dirtyContent || rt.dirtyName) {
                enterConflict(clientKey, latest.revision);
                return { ok: false, conflict: true, error: err };
              }

              let merged = null;
              replaceByKey(clientKey, (d) => {
                merged = {
                  ...d,
                  name: latest.name,
                  revision: latest.revision,
                  createdAt: latest.createdAt,
                  updatedAt: latest.updatedAt,
                  ...hydrated.fields,
                  attached: { ...(hydrated.fields.attached ?? {}), [key]: entry },
                  loaded: true,
                  loading: false,
                  saving: true,
                  remoteVersion: (d.remoteVersion ?? 0) + 1,
                };
                return merged;
              });
              if (merged) {
                rt.lastSerializedBody = contentFingerprint(kindName, merged, kind);
                rt.desiredRevision = latest.revision;
              }
            }
          }
        } finally {
          rt.inFlightWrite = null;
        }
        return { ok: false, conflict: true };
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) {
          return { ok: true, stale: true };
        }
        if (isNotFound(err)) {
          enterDetached(clientKey);
          return { ok: false, detached: true, error: err };
        }
        const formatted = formatSaveError(kindName, err);
        rt.version = Math.max(rt.version, rt.savedVersion + 1);
        rt.dirtyContent = true;
        replaceByKey(clientKey, (d) => ({ ...d, saving: false, saveError: formatted, dirty: true }));
        return { ok: false, error: err };
      } finally {
        if (rt.inFlight === task) rt.inFlight = null;
      }
    })();

    rt.inFlight = task;
    return task;
  }

  async function saveDetachedAsNew(id) {
    const doc = findDoc(id);
    if (!doc || !doc.detached || !isPersistedMode()) return { ok: false };
    const clientKey = doc.clientKey;
    const rt = runtimeFor(clientKey, doc);
    if (rt.inFlight) await rt.inFlight;

    const boundEpoch = epoch;
    const link = api.bind?.();
    const isLive = () => boundEpoch === epoch && (!link || link.live());

    const task = (async () => {
      try {
        const startDoc = findByKey(clientKey);
        if (!startDoc || !startDoc.detached || !isLive()) return { ok: false };
        replaceByKey(clientKey, (d) => ({ ...d, saving: true, saveError: null }));

        const oldId = startDoc.id;
        const targetVersion = rt.version;
        const newTracker = createAttachmentTracker();
        const promotedResult = await withTrackedCreate(boundEpoch, async ({ onCreated, onAbandon }) => {
          const res = await createDocumentWithAttachments(kindName, startDoc, kind, {
            name: startDoc.name,
            tracker: newTracker,
            api,
            link,
            isLive,
            onCreated,
            onAbandon,
          });
          if (res.stale || !isLive()) return { stale: true };

          aliases.set(oldId, res.document.id);
          aliases.set(clientKey, res.document.id);
          rt.attachments = newTracker;
          rt.savedVersion = targetVersion;

          let promoted = null;
          store.update((state) => {
            const items = state.items
              .map((d) => {
                if (d.clientKey !== clientKey) return d;
                promoted = {
                  ...d,
                  id: res.document.id,
                  persisted: true,
                  revision: res.document.revision,
                  createdAt: res.document.createdAt,
                  updatedAt: res.document.updatedAt,
                  detached: false,
                  conflict: null,
                  saving: false,
                  saveError: null,
                  dirty: rt.version > rt.savedVersion,
                };
                return promoted;
              })
              .sort(compareCreatedAsc);
            return {
              ...state,
              items,
              openId: state.openId === oldId ? res.document.id : state.openId,
              made: Math.max(state.made, items.length),
            };
          });
          return { stale: false, promoted };
        });
        if (promotedResult.stale || !isLive()) return { ok: true, stale: true };
        const promoted = promotedResult.promoted;

        if (promoted) {
          rt.lastSerializedBody = contentFingerprint(kindName, promoted, kind);
        }
        if (rt.version === rt.savedVersion) {
          rt.dirtyContent = false;
          rt.dirtyName = false;
          rt.flushRequested = false;
        } else if (!rt.deleted) {
          scheduleSave(clientKey, { immediate: false });
        }

        return { ok: true, document: promoted };
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) {
          return { ok: true, stale: true };
        }
        const formatted = formatSaveError(kindName, err);
        replaceByKey(clientKey, (d) => ({ ...d, saving: false, saveError: formatted, dirty: true }));
        return { ok: false, error: err };
      } finally {
        if (rt.inFlight === task) rt.inFlight = null;
      }
    })();

    rt.inFlight = task;
    return task;
  }

  function discardDetached(id) {
    const doc = findDoc(id);
    if (!doc) return;
    removeLocalDocument(doc.clientKey, doc.id);
  }

  return {
    subscribe: (run) => store.subscribe(({ items, openId }) => run({ items, openId })),
    resolveId,
    find: findDoc,
    ensureLoaded,
    flush,
    flushAll,
    retrySave,
    _retryTransient: retryTransient,
    _clearLoadErrors() {
      store.update((state) =>
        state.items.some((d) => d.loadError)
          ? { ...state, items: state.items.map((d) => (d.loadError ? { ...d, loadError: null } : d)) }
          : state,
      );
    },
    setAttached,
    keepMine,
    loadTheirs,
    saveMineAsCopy,
    saveDetachedAsNew,
    discardDetached,
    viewport(id) {
      const doc = findDoc(id);
      if (!doc) return null;
      return viewports.get(doc.clientKey) ?? null;
    },
    setViewport(id, vp) {
      const doc = findDoc(id);
      if (!doc || !vp) return;
      viewports.set(doc.clientKey, { ...(viewports.get(doc.clientKey) ?? {}), ...vp });
    },
    reset() {
      epoch++;
      cancelAllTimers();
      aliases.clear();
      viewports.clear();
      runtimes.clear();
      inFlightCreates = 0;
      deferredCreates.length = 0;
      seenCreatedIds.clear();
      localDeletingIds.clear();
      store.set(fresh());
    },
    _loadMetadata(metas) {
      epoch++;
      cancelAllTimers();
      aliases.clear();
      viewports.clear();
      runtimes.clear();
      inFlightCreates = 0;
      deferredCreates.length = 0;
      seenCreatedIds.clear();
      localDeletingIds.clear();
      if (!metas.length) {
        store.set(fresh());
        return;
      }
      const items = metas.map(fromMeta).sort(compareCreatedAsc);
      const openId = pickMostRecentlyUpdated(items);
      const made = Math.max(items.length, maxBlankNumber(items, kind.noun));
      store.set({ items, openId, made });
    },
    _onDocumentCreated(meta) {
      if (!isPersistedMode() || !meta?.id) return;
      if (seenCreatedIds.has(meta.id) || localDeletingIds.has(meta.id)) return;
      if (inFlightCreates > 0) {
        if (!deferredCreates.some((e) => e.meta.id === meta.id)) {
          deferredCreates.push({ meta, epoch });
        }
        return;
      }
      applyRemoteCreated(meta);
    },
    _onDocumentUpdated(meta) {
      if (!isPersistedMode() || !meta?.id) return;
      const deferred = deferredCreates.find((e) => e.meta.id === meta.id);
      if (deferred) {
        deferred.meta = { ...deferred.meta, ...meta };
        return;
      }
      const doc = findDoc(meta.id);
      if (!doc || !doc.persisted) return;
      const rt = runtimeFor(doc.clientKey, doc);

      // Echo / stale suppression (covers both SSE-before-HTTP and HTTP-before-SSE).
      if (doc.revision != null && meta.revision <= doc.revision) return;
      if (rt.inFlightWrite && meta.revision === rt.inFlightWrite.expectedRevision) return;
      if (rt.inFlightWrite && (rt.inFlightWrite.kind === "rename" || rt.inFlightWrite.kind === "attach")) {
        return;
      }

      if (doc.detached) return;
      if (isDirtyDoc(doc)) {
        enterConflict(doc.clientKey, meta.revision);
        return;
      }

      // Unloaded tab: refresh metadata only (and note desiredRevision if a load is in flight).
      if (!doc.loaded) {
        if (doc.loading) {
          rt.desiredRevision = Math.max(rt.desiredRevision ?? 0, meta.revision);
        }
        replaceByKey(doc.clientKey, (d) => ({
          ...d,
          name: meta.name,
          revision: meta.revision,
          createdAt: meta.createdAt ?? d.createdAt,
          updatedAt: meta.updatedAt ?? d.updatedAt,
        }));
        return;
      }

      // Loaded background tab: refresh metadata and mark stale so opening it re-fetches.
      if (get(store).openId !== doc.id) {
        rt.lastSerializedBody = null;
        replaceByKey(doc.clientKey, (d) => ({
          ...d,
          name: meta.name,
          revision: meta.revision,
          createdAt: meta.createdAt ?? d.createdAt,
          updatedAt: meta.updatedAt ?? d.updatedAt,
          loaded: false,
        }));
        return;
      }

      // Clean loaded open tab: deduplicate if already reloading this revision or newer.
      if (rt.reloadingPromise && meta.revision <= (rt.desiredRevision ?? 0)) return;
      replaceByKey(doc.clientKey, (d) => ({
        ...d,
        name: meta.name,
        createdAt: meta.createdAt ?? d.createdAt,
        updatedAt: meta.updatedAt ?? d.updatedAt,
      }));
      reloadCleanOpen(doc.clientKey, meta.revision);
    },
    _onDocumentDeleted(id) {
      if (!isPersistedMode() || !id) return;
      if (localDeletingIds.has(id)) return;
      for (let i = deferredCreates.length - 1; i >= 0; i--) {
        if (deferredCreates[i].meta.id === id) {
          deferredCreates.splice(i, 1);
          return;
        }
      }
      const doc = findDoc(id);
      if (!doc || !doc.persisted) return;

      // Dirty local drafts become detached unsaved drafts with Save as new / Discard.
      if (isDirtyDoc(doc)) {
        enterDetached(doc.clientKey);
        return;
      }

      const wasOpen = get(store).openId === doc.id;
      const deletedName = doc.name;
      removeLocalDocument(doc.clientKey, doc.id);

      notifyRemoteDeleted({
        kind: kindName,
        id: doc.id,
        name: deletedName,
        wasOpen,
        message: `${deletedName} was deleted on another client`,
      });
    },
    async _resyncMetadata(metas) {
      if (!isPersistedMode()) return;
      const metaById = new Map(metas.map((m) => [m.id, m]));
      const seenIds = new Set();
      const toReload = [];

      store.update((state) => {
        if (isUntouchedSoleBlank(state) && metas.length > 0) {
          const replaced = state.items[0];
          clearTimer(runtimes.get(replaced.clientKey));
          viewports.delete(replaced.clientKey);
          runtimes.delete(replaced.clientKey);
          const items = metas.map(fromMeta).sort(compareCreatedAsc);
          return {
            items,
            openId: pickMostRecentlyUpdated(items),
            made: Math.max(state.made, items.length, maxBlankNumber(items, kind.noun)),
          };
        }

        const prevOpenIndex = state.items.findIndex((d) => d.id === state.openId);
        const kept = [];

        for (const doc of state.items) {
          // Always preserve local-only drafts across resync.
          if (!doc.persisted) {
            kept.push(doc);
            continue;
          }

          const meta = metaById.get(doc.id);
          if (!meta) {
            // Vanished on server: detach if dirty, drop cleanly otherwise.
            if (isDirtyDoc(doc)) {
              const rt = runtimes.get(doc.clientKey);
              clearTimer(rt);
              if (rt) rt.flushRequested = false;
              kept.push({
                ...doc,
                detached: true,
                conflict: null,
                saving: false,
                saveError: null,
                dirty: true,
              });
            } else {
              const rt = runtimes.get(doc.clientKey);
              clearTimer(rt);
              if (rt) rt.deleted = true;
              viewports.delete(doc.clientKey);
              runtimes.delete(doc.clientKey);
            }
            continue;
          }

          seenIds.add(doc.id);
          if (isDirtyDoc(doc)) {
            if (!doc.detached && doc.revision != null && meta.revision > doc.revision) {
              const rt = runtimes.get(doc.clientKey);
              clearTimer(rt);
              if (rt) rt.flushRequested = false;
              const prevRev = doc.conflict?.serverRevision ?? null;
              const nextRev = prevRev != null ? Math.max(prevRev, meta.revision) : meta.revision;
              kept.push({
                ...doc,
                conflict: { serverRevision: nextRev },
                saving: false,
                saveError: null,
                dirty: true,
              });
            } else {
              kept.push(doc);
            }
            continue;
          }

          const rt = runtimeFor(doc.clientKey, doc);
          if (doc.revision != null && meta.revision > doc.revision) {
            if (!doc.loaded) {
              if (doc.loading) {
                rt.desiredRevision = Math.max(rt.desiredRevision ?? 0, meta.revision);
              }
              kept.push({
                ...doc,
                name: meta.name,
                revision: meta.revision,
                createdAt: meta.createdAt ?? doc.createdAt,
                updatedAt: meta.updatedAt ?? doc.updatedAt,
                loadError: null,
              });
            } else if (state.openId !== doc.id) {
              rt.lastSerializedBody = null;
              kept.push({
                ...doc,
                name: meta.name,
                revision: meta.revision,
                createdAt: meta.createdAt ?? doc.createdAt,
                updatedAt: meta.updatedAt ?? doc.updatedAt,
                loaded: false,
                loadError: null,
              });
            } else {
              toReload.push({ clientKey: doc.clientKey, revision: meta.revision });
              kept.push({
                ...doc,
                name: meta.name,
                createdAt: meta.createdAt ?? doc.createdAt,
                updatedAt: meta.updatedAt ?? doc.updatedAt,
                loadError: null,
              });
            }
          } else {
            kept.push({
              ...doc,
              name: meta.name,
              createdAt: meta.createdAt ?? doc.createdAt,
              updatedAt: meta.updatedAt ?? doc.updatedAt,
              loadError: null,
            });
          }
        }

        // Insert newly created remote documents in created_at ascending order.
        for (const meta of metas) {
          if (seenIds.has(meta.id) || localDeletingIds.has(meta.id)) continue;
          kept.push(fromMeta(meta));
        }

        if (!kept.length) {
          const next = blankDocument(state.made + 1);
          return { items: [next], openId: next.id, made: state.made + 1 };
        }

        const items = kept.sort(compareCreatedAsc);
        const openStillPresent = items.some((d) => d.id === state.openId);
        const openId = openStillPresent
          ? state.openId
          : items[Math.min(Math.max(prevOpenIndex, 0), items.length - 1)].id;
        return {
          items,
          openId,
          made: Math.max(state.made, items.length, maxBlankNumber(items, kind.noun)),
        };
      });

      if (toReload.length) {
        await Promise.all(toReload.map(({ clientKey, revision }) => reloadCleanOpen(clientKey, revision)));
      }
    },
    bind() {
      const bound = epoch;
      return { live: () => bound === epoch };
    },
    current() {
      const { items, openId } = get(store);
      return items.find((doc) => doc.id === openId) ?? items[0];
    },
    create() {
      const prev = get(store).openId;
      let made;
      store.update((state) => {
        made = blankDocument(state.made + 1);
        return { items: [...state.items, made], openId: made.id, made: state.made + 1 };
      });
      if (prev) flush(prev);
      return made;
    },
    open(id) {
      const resolved = resolveId(id);
      const prev = get(store).openId;
      if (prev && prev !== resolved) flush(prev);
      store.update((state) => (state.items.some((doc) => doc.id === resolved) ? { ...state, openId: resolved } : state));
      const target = findDoc(resolved);
      if (target && !target.loaded && isPersistedMode()) {
        return ensureLoaded(target.id).catch(() => null);
      }
      return Promise.resolve(target);
    },
    rename(id, name) {
      const trimmed = name?.trim();
      if (!trimmed) return Promise.resolve();
      const doc = findDoc(id);
      if (!doc || trimmed === doc.name) return Promise.resolve(doc);
      const rt = runtimeFor(doc.clientKey, doc);
      const prevName = doc.name;
      if (isPersistedMode() && doc.persisted && !isPausedDoc(doc) && !rt.dirtyContent) {
        if (rt.previousNameBeforeRename === null && !rt.dirtyName) {
          rt.previousNameBeforeRename = prevName;
        }
      } else {
        rt.previousNameBeforeRename = null;
      }
      replaceByKey(doc.clientKey, (d) => ({ ...d, name: trimmed }));
      if (!isPersistedMode()) return Promise.resolve(findByKey(doc.clientKey));
      rt.version++;
      rt.dirtyName = true;
      if (isPausedDoc(doc)) {
        replaceByKey(doc.clientKey, (d) => ({ ...d, dirty: true }));
        return Promise.resolve({
          ok: false,
          conflict: Boolean(doc.conflict),
          detached: Boolean(doc.detached),
        });
      }
      replaceByKey(doc.clientKey, (d) => ({ ...d, dirty: true, saveError: null }));
      return scheduleSave(doc.clientKey, { immediate: true });
    },
    duplicate(id) {
      const doc = findDoc(id);
      if (!doc) return undefined;
      if (!isPersistedMode()) {
        let made;
        store.update((state) => {
          const index = state.items.findIndex((d) => d.clientKey === doc.clientKey);
          if (index === -1) return state;
          const from = state.items[index];
          // A copy has no Artifacts: those belong to the document that made them.
          made = {
            ...structuredClone(from),
            id: newId(kindName),
            clientKey: newKey(kindName),
            name: `${from.name} copy`,
            attached: {},
            persisted: false,
            loaded: true,
            loading: false,
            revision: null,
            createdAt: null,
            updatedAt: null,
            dirty: false,
            saving: false,
            conflict: null,
            detached: false,
            saveError: null,
          };
          const items = [...state.items];
          items.splice(index + 1, 0, made);
          return { ...state, items, openId: made.id };
        });
        return made;
      }
      return (async () => {
        const boundEpoch = epoch;
        const link = api.bind?.();
        const isLive = () => boundEpoch === epoch && (!link || link.live());
        let source = findDoc(doc.clientKey);
        if (!source) return null;
        if (!source.loaded) {
          source = await ensureLoaded(source.id);
          if (!source || !isLive()) return null;
        }
        await flush(source.id);
        if (!isLive()) return null;
        source = findDoc(source.clientKey);
        if (!source) return null;

        const copySource = { ...source, attached: {} };
        const copyTracker = createAttachmentTracker();
        const copyName = `${source.name} copy`;
        return withTrackedCreate(boundEpoch, async ({ onCreated, onAbandon }) => {
          const res = await createDocumentWithAttachments(kindName, copySource, kind, {
            name: copyName,
            tracker: copyTracker,
            api,
            link,
            isLive,
            onCreated,
            onAbandon,
          });
          if (res.stale || !isLive()) return null;

          const fields = duplicatedInMemoryFields(kindName, copySource, kind);
          const made = {
            ...fromMeta(res.document),
            ...fields,
            attached: {},
            loaded: true,
            loading: false,
          };
          const rt = runtimeFor(made.clientKey, made);
          rt.attachments = copyTracker;
          rt.lastSerializedBody = contentFingerprint(kindName, made, kind);
          store.update((state) => {
            const items = [...state.items, made].sort(compareCreatedAsc);
            return { ...state, items, openId: made.id, made: Math.max(state.made, items.length) };
          });
          return made;
        });
      })();
    },
    remove(id) {
      const doc = findDoc(id);
      if (!doc) return Promise.resolve();
      const rt = runtimeFor(doc.clientKey, doc);
      clearTimer(rt);
      rt.deleted = true;

      if (!isPersistedMode() || !doc.persisted || doc.detached) {
        removeLocalDocument(doc.clientKey, doc.id);
        return Promise.resolve();
      }

      const boundEpoch = epoch;
      const link = api.bind?.();
      localDeletingIds.add(doc.id);
      return (async () => {
        try {
          await api.remove(doc.id, link);
        } catch (err) {
          if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) return;
          if (!isNotFound(err)) {
            localDeletingIds.delete(doc.id);
            rt.deleted = false;
            throw err;
          }
        }
        if (boundEpoch !== epoch || (link && !link.live())) return;
        removeLocalDocument(doc.clientKey, doc.id);
      })();
    },
    change(id, fields) {
      const doc = findDoc(id);
      if (!doc) return;
      const rt = runtimeFor(doc.clientKey, doc);
      const normalized = kind.normalizeFields ? kind.normalizeFields(fields) : { fields, viewport: null };
      if (normalized.viewport) {
        viewports.set(doc.clientKey, { ...(viewports.get(doc.clientKey) ?? {}), ...normalized.viewport });
      }
      const nextDoc = { ...doc, ...normalized.fields };
      const serialized = contentFingerprint(kindName, nextDoc, kind);

      if (!isPersistedMode()) {
        if (serialized !== null) rt.lastSerializedBody = serialized;
        replaceByKey(doc.clientKey, () => nextDoc);
        return;
      }

      if (serialized !== null && serialized === rt.lastSerializedBody) {
        return;
      }
      rt.lastSerializedBody = serialized;

      // Keep untouched blank local tabs out of Marasi until non-empty, renamed, or attached.
      if (!nextDoc.persisted && kind.isEmpty(nextDoc) && !hasAttached(nextDoc) && !rt.dirtyName) {
        clearTimer(rt);
        replaceByKey(doc.clientKey, () => ({ ...nextDoc, dirty: false }));
        return;
      }

      rt.version++;
      rt.dirtyContent = true;
      replaceByKey(doc.clientKey, () => ({ ...nextDoc, dirty: true, saveError: null }));
      scheduleSave(doc.clientKey, { immediate: false });
    },
  };
}

export function createToolDocuments(
  kinds,
  { api = null, autosaveMs = DEFAULT_AUTOSAVE_MS, onRemoteDeleted = null, onRemoteRenamed = null } = {},
) {
  let nextId = 1;
  let nextKey = 1;
  const newId = (kindName) => `${kindName}-${nextId++}`;
  const newKey = (kindName) => `${kindName}-slot-${nextKey++}`;

  const mode = writable(api ? "persisted" : "memory");
  let project = null;
  let loadEpoch = 0;

  const remoteDeletedListeners = new Set();
  if (typeof onRemoteDeleted === "function") remoteDeletedListeners.add(onRemoteDeleted);
  const notifyRemoteDeleted = (info) => {
    for (const listener of [...remoteDeletedListeners]) listener(info);
  };

  const remoteRenamedListeners = new Set();
  if (typeof onRemoteRenamed === "function") remoteRenamedListeners.add(onRemoteRenamed);
  const notifyRemoteRenamed = (info) => {
    for (const listener of [...remoteRenamedListeners]) listener(info);
  };

  const collections = Object.fromEntries(
    Object.entries(kinds).map(([name, kind]) => [
      name,
      createCollection(name, kind, {
        newId,
        newKey,
        api,
        getMode: () => get(mode),
        autosaveMs,
        notifyRemoteDeleted,
        notifyRemoteRenamed,
      }),
    ]),
  );

  const byServiceKind = new Map(
    Object.entries(kinds).map(([name, kind]) => [kind.serviceKind, collections[name]]),
  );

  const collectionForEvent = (payload) => {
    if (!payload || get(mode) !== "persisted") return null;
    if (payload.owner_type !== DOCUMENT_OWNER_TYPE || payload.owner_id !== DOCUMENT_OWNER_ID) {
      return null;
    }
    return byServiceKind.get(payload.kind) ?? null;
  };

  const editorPending = writable(new Set());
  const flushSources = new Set();
  let reportSync = null;

  const openCounts = derived([mode, ...Object.values(collections)], ([currentMode, ...states]) =>
    Object.fromEntries(
      Object.keys(collections).map((name, i) => [
        name,
        states[i].items.filter((doc) =>
          currentMode === "memory"
            ? !kinds[name].isEmpty(doc)
            : Boolean(doc.dirty || doc.saving || doc.saveError || doc.conflict || doc.detached),
        ).length,
      ]),
    ),
  );

  const pendingSaves = derived(
    [mode, editorPending, ...Object.values(collections)],
    ([currentMode, pendingEditors, ...states]) => {
      if (currentMode !== "persisted") return false;
      if (pendingEditors.size > 0) return true;
      return states.some((state) =>
        state.items.some(
          (doc) => !doc.conflict && !doc.detached && !doc.saveError && Boolean(doc.dirty || doc.saving),
        ),
      );
    },
  );

  return {
    mode: { subscribe: mode.subscribe },
    kind(name) {
      const collection = collections[name];
      if (!collection) throw new Error(`unknown tool document kind: ${name}`);
      return collection;
    },
    openCounts,
    pendingSaves,
    setEditorPending(key, pending) {
      editorPending.update((set) => {
        const has = set.has(key);
        if (Boolean(pending) === has) return set;
        const next = new Set(set);
        if (pending) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    clear() {
      loadEpoch++;
      project = null;
      mode.set(api ? "persisted" : "memory");
      editorPending.set(new Set());
      for (const collection of Object.values(collections)) collection.reset();
    },
    async load() {
      if (!api) return;
      const myEpoch = ++loadEpoch;
      const link = api.bind?.();
      const entries = Object.entries(kinds);
      try {
        const lists = await Promise.all(entries.map(([, kind]) => api.listMetadata(kind.serviceKind, link)));
        if (myEpoch !== loadEpoch || (link && !link.live())) return;
        mode.set("persisted");
        entries.forEach(([name], i) => {
          collections[name]._loadMetadata(lists[i]);
        });
      } catch (err) {
        if (myEpoch !== loadEpoch || isSuperseded(err) || (link && !link.live())) return;
        if (isNotFound(err)) {
          mode.set("memory");
          for (const collection of Object.values(collections)) collection.reset();
          return;
        }
        throw err;
      }
    },
    async resync() {
      if (!api) return;
      const myEpoch = loadEpoch;
      const link = api.bind?.();
      const entries = Object.entries(kinds);
      try {
        const lists = await Promise.all(entries.map(([, kind]) => api.listMetadata(kind.serviceKind, link)));
        if (myEpoch !== loadEpoch || (link && !link.live())) return;
        mode.set("persisted");
        await Promise.all(entries.map(([name], i) => collections[name]._resyncMetadata(lists[i])));
        if (myEpoch !== loadEpoch || (link && !link.live())) return;
        await Promise.all(Object.values(collections).map((c) => c._retryTransient()));
      } catch (err) {
        if (myEpoch !== loadEpoch || isSuperseded(err) || (link && !link.live())) return;
        if (isNotFound(err)) {
          mode.set("memory");
          return;
        }
        throw err;
      }
    },
    async onStreamOpen() {
      if (get(mode) !== "persisted") return;
      for (const collection of Object.values(collections)) collection._clearLoadErrors();
      await Promise.all(Object.values(collections).map((c) => c._retryTransient()));
    },
    async flushAll() {
      await Promise.all(Object.values(collections).map((c) => c.flushAll()));
    },
    registerFlushSource(fn) {
      if (typeof fn !== "function") return () => {};
      flushSources.add(fn);
      return () => flushSources.delete(fn);
    },
    setReportSync(fn) {
      reportSync = typeof fn === "function" ? fn : null;
    },
    async saveBeforeLeaving({ timeoutMs = DEFAULT_LEAVE_MS } = {}) {
      let timedOut = false;
      const run = async () => {
        if (flushSources.size) {
          await Promise.all(
            [...flushSources].map((fn) =>
              Promise.resolve()
                .then(() => fn())
                .catch(() => {}),
            ),
          );
        }
        await Promise.all(Object.values(collections).map((c) => c.flushAll()));
      };
      if (timeoutMs > 0) {
        let timer = null;
        try {
          await Promise.race([
            run(),
            new Promise((resolve) => {
              timer = setTimeout(() => {
                timedOut = true;
                resolve();
              }, timeoutMs);
            }),
          ]);
        } finally {
          if (timer !== null) clearTimeout(timer);
        }
      } else {
        await run();
      }
      if (reportSync) {
        try {
          await reportSync();
        } catch {}
      }
      return {
        timedOut,
        unsaved: get(openCounts),
        pending: get(pendingSaves),
      };
    },
    onDocumentCreated(payload) {
      const collection = collectionForEvent(payload);
      if (!collection) return;
      collection._onDocumentCreated(toDocumentMeta(payload));
    },
    onDocumentUpdated(payload) {
      const collection = collectionForEvent(payload);
      if (!collection) return;
      collection._onDocumentUpdated(toDocumentMeta(payload));
    },
    onDocumentDeleted(payload) {
      const collection = collectionForEvent(payload);
      if (!collection || !payload?.id) return;
      collection._onDocumentDeleted(payload.id);
    },
    onRemoteDeleted(listener) {
      remoteDeletedListeners.add(listener);
      return () => remoteDeletedListeners.delete(listener);
    },
    onRemoteRenamed(listener) {
      remoteRenamedListeners.add(listener);
      return () => remoteRenamedListeners.delete(listener);
    },
    // Retained for standalone in-memory callers and existing unit tests.
    useProject(path) {
      if (path === project) return;
      project = path;
      for (const collection of Object.values(collections)) collection.reset();
    },
  };
}
