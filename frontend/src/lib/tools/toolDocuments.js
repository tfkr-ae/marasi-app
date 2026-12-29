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
import { isSuperseded } from "../service/errors.js";
import { DOCUMENT_KINDS } from "../../stores/toolDocumentsApi.js";
import {
  contentFingerprint,
  createAttachmentTracker,
  createDocumentWithAttachments,
  duplicatedInMemoryFields,
  hydratePersistedBody,
  needsAttachmentUpload,
  preparePersistedBody,
  pruneUnreferencedAttachments,
  shellBodyForCreate,
} from "./documentAttachments.js";

const DEFAULT_AUTOSAVE_MS = 500;

const isNotFound = (err) => err?.status === 404 || err?.code === "not_found";

function extractViewport(appState) {
  if (!appState || typeof appState !== "object") return null;
  const vp = {};
  if (appState.scrollX !== undefined) vp.scrollX = appState.scrollX;
  if (appState.scrollY !== undefined) vp.scrollY = appState.scrollY;
  if (appState.zoom !== undefined) vp.zoom = appState.zoom;
  return Object.keys(vp).length ? vp : null;
}

function persistedDrawingAppState(appState) {
  if (!appState || typeof appState !== "object") return {};
  return appState.viewBackgroundColor !== undefined
    ? { viewBackgroundColor: appState.viewBackgroundColor }
    : {};
}

function nonDeletedElements(elements) {
  return Array.isArray(elements) ? elements.filter((el) => el && !el.isDeleted) : [];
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
  const resolved = documents.resolveId?.(id) ?? id;
  let doc = get(documents).items.find((d) => d.id === resolved || d.clientKey === id) ?? null;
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

function createCollection(kindName, kind, { newId, newKey, api, getMode, autosaveMs }) {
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
      revision: null,
      createdAt: null,
      updatedAt: null,
      dirty: false,
      saving: false,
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
    revision: meta.revision ?? 1,
    createdAt: meta.createdAt ?? null,
    updatedAt: meta.updatedAt ?? null,
    dirty: false,
    saving: false,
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

  const runtimeFor = (clientKey, doc = null) => {
    let rt = runtimes.get(clientKey);
    if (!rt) {
      rt = {
        timer: null,
        inFlight: null,
        loadingPromise: null,
        version: 0,
        savedVersion: 0,
        dirtyContent: false,
        dirtyName: false,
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

  const findDoc = (id) => {
    const resolved = resolveId(id);
    const { items } = get(store);
    return items.find((d) => d.id === resolved || d.clientKey === id) ?? null;
  };

  const findByKey = (clientKey) => get(store).items.find((d) => d.clientKey === clientKey) ?? null;

  const replaceByKey = (clientKey, fn) =>
    store.update((state) => ({
      ...state,
      items: state.items.map((doc) => (doc.clientKey === clientKey ? fn(doc) : doc)),
    }));

  const isPersistedMode = () => Boolean(api) && getMode() === "persisted";

  async function ensureLoaded(id) {
    const doc = findDoc(id);
    if (!doc) return null;
    if (doc.loaded || !doc.persisted || !isPersistedMode()) return doc;
    const rt = runtimeFor(doc.clientKey, doc);
    if (rt.loadingPromise) return rt.loadingPromise;

    const boundEpoch = epoch;
    const link = api.bind?.();
    replaceByKey(doc.clientKey, (d) => ({ ...d, loading: true }));

    const task = (async () => {
      const isLive = () => boundEpoch === epoch && (!link || link.live());
      try {
        const full = await api.get(doc.id, link);
        if (!isLive()) return null;
        const hydrated = await hydratePersistedBody(kindName, full.body, kind, {
          docId: doc.id,
          tracker: rt.attachments,
          api,
          link,
          isLive,
        });
        if (hydrated.stale || !isLive()) return null;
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
          };
          return updated;
        });
        if (updated) {
          rt.lastSerializedBody = contentFingerprint(kindName, updated, kind);
          rt.savedVersion = rt.version;
        }
        return updated;
      } catch (err) {
        if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) return null;
        replaceByKey(doc.clientKey, (d) => ({ ...d, loading: false }));
        throw err;
      } finally {
        if (rt.loadingPromise === task) rt.loadingPromise = null;
      }
    })();

    rt.loadingPromise = task;
    return task;
  }

  function scheduleSave(clientKey, { immediate = false } = {}) {
    if (!isPersistedMode()) return Promise.resolve({ ok: true });
    const rt = runtimeFor(clientKey);
    clearTimer(rt);
    if (rt.inFlight) {
      if (immediate) rt.flushRequested = true;
      return rt.inFlight.then(() => {
        if (immediate && rt.version > rt.savedVersion && !rt.deleted) {
          return scheduleSave(clientKey, { immediate: true });
        }
        return { ok: !findByKey(clientKey)?.saveError };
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

          const targetVersion = rt.version;
          const sendName = rt.dirtyName;
          const sendContent = rt.dirtyContent;

          replaceByKey(clientKey, (d) => ({ ...d, saving: true }));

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
            const created = await api.create(
              { kind: kind.serviceKind, name: doc.name, body: initialBody },
              link,
            );
            if (!isLive()) return { ok: true, stale: true };
            if (rt.deleted) {
              // Document was deleted locally while POST was in flight; clean up on server.
              api.remove(created.id, link).catch(() => {});
              return { ok: true };
            }
            aliases.set(oldId, created.id);
            aliases.set(clientKey, created.id);
            store.update((state) => ({
              ...state,
              openId: state.openId === oldId ? created.id : state.openId,
              items: state.items.map((d) =>
                d.clientKey === clientKey
                  ? {
                      ...d,
                      id: created.id,
                      persisted: true,
                      revision: created.revision,
                      createdAt: created.createdAt,
                      updatedAt: created.updatedAt,
                    }
                  : d,
              ),
            }));
            if (withAttachments) {
              const prepared = await preparePersistedBody(kindName, doc, kind, {
                docId: created.id,
                tracker: rt.attachments,
                api,
                link,
                isLive,
              });
              if (prepared.stale || !isLive()) return { ok: true, stale: true };
              if (rt.deleted) return { ok: true };
              const updated = await api.update(
                created.id,
                { body: prepared.body, revision: created.revision },
                link,
              );
              if (!isLive()) return { ok: true, stale: true };
              replaceByKey(clientKey, (d) => ({
                ...d,
                revision: updated.revision,
                updatedAt: updated.updatedAt,
              }));
              await pruneUnreferencedAttachments(
                created.id,
                prepared.referencedAttachmentIds,
                rt.attachments,
                api,
                link,
                isLive,
              );
            }
          } else if (sendName && !sendContent) {
            const meta = await api.rename(doc.id, doc.name, { revision: doc.revision }, link);
            if (!isLive()) return { ok: true, stale: true };
            replaceByKey(clientKey, (d) => ({
              ...d,
              revision: meta.revision,
              updatedAt: meta.updatedAt,
            }));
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
            const updated = await api.update(
              doc.id,
              { body: prepared.body, ...(sendName ? { name: doc.name } : {}), revision: doc.revision },
              link,
            );
            if (!isLive()) return { ok: true, stale: true };
            replaceByKey(clientKey, (d) => ({
              ...d,
              revision: updated.revision,
              updatedAt: updated.updatedAt,
            }));
            await pruneUnreferencedAttachments(
              doc.id,
              prepared.referencedAttachmentIds,
              rt.attachments,
              api,
              link,
              isLive,
            );
          }

          rt.savedVersion = targetVersion;

          if (rt.version === rt.savedVersion) {
            rt.dirtyContent = false;
            rt.dirtyName = false;
            rt.flushRequested = false;
            replaceByKey(clientKey, (d) => ({ ...d, dirty: false, saving: false, saveError: null }));
            return { ok: true };
          }

          // More edits arrived while this write was in flight.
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
        rt.flushRequested = false;
        replaceByKey(clientKey, (d) => ({ ...d, saving: false, saveError: err, dirty: true }));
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
    const rt = runtimeFor(doc.clientKey, doc);
    clearTimer(rt);
    if (rt.inFlight || rt.version > rt.savedVersion) {
      return scheduleSave(doc.clientKey, { immediate: true });
    }
    return { ok: true };
  }

  async function flushAll() {
    if (!isPersistedMode()) return;
    const { items } = get(store);
    await Promise.all(items.map((doc) => flush(doc.id)));
  }

  return {
    subscribe: (run) => store.subscribe(({ items, openId }) => run({ items, openId })),
    resolveId,
    ensureLoaded,
    flush,
    flushAll,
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
      store.set(fresh());
    },
    _loadMetadata(metas) {
      epoch++;
      cancelAllTimers();
      aliases.clear();
      viewports.clear();
      runtimes.clear();
      if (!metas.length) {
        store.set(fresh());
        return;
      }
      const items = metas.map(fromMeta).sort(compareCreatedAsc);
      const openId = pickMostRecentlyUpdated(items);
      const made = Math.max(items.length, maxBlankNumber(items, kind.noun));
      store.set({ items, openId, made });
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
        return ensureLoaded(target.id);
      }
      return Promise.resolve(target);
    },
    rename(id, name) {
      const trimmed = name?.trim();
      if (!trimmed) return Promise.resolve();
      const doc = findDoc(id);
      if (!doc || trimmed === doc.name) return Promise.resolve(doc);
      const rt = runtimeFor(doc.clientKey, doc);
      replaceByKey(doc.clientKey, (d) => ({ ...d, name: trimmed }));
      if (!isPersistedMode()) return Promise.resolve(findByKey(doc.clientKey));
      rt.version++;
      rt.dirtyName = true;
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
        const res = await createDocumentWithAttachments(kindName, copySource, kind, {
          name: copyName,
          tracker: copyTracker,
          api,
          link,
          isLive,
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
      })();
    },
    remove(id) {
      const doc = findDoc(id);
      if (!doc) return Promise.resolve();
      const rt = runtimeFor(doc.clientKey, doc);
      clearTimer(rt);
      rt.deleted = true;

      const removeLocal = () => {
        viewports.delete(doc.clientKey);
        runtimes.delete(doc.clientKey);
        store.update((state) => {
          const index = state.items.findIndex((d) => d.clientKey === doc.clientKey);
          if (index === -1) return state;
          const items = state.items.filter((d) => d.clientKey !== doc.clientKey);
          if (!items.length) {
            const next = blankDocument(state.made + 1);
            return { items: [next], openId: next.id, made: state.made + 1 };
          }
          const openId =
            state.openId === doc.id ? items[Math.min(index, items.length - 1)].id : state.openId;
          return { ...state, items, openId };
        });
      };

      if (!isPersistedMode() || !doc.persisted) {
        removeLocal();
        return Promise.resolve();
      }

      const boundEpoch = epoch;
      const link = api.bind?.();
      return (async () => {
        try {
          await api.remove(doc.id, link);
        } catch (err) {
          if (boundEpoch !== epoch || isSuperseded(err) || (link && !link.live())) return;
          if (!isNotFound(err)) {
            rt.deleted = false;
            throw err;
          }
        }
        if (boundEpoch !== epoch || (link && !link.live())) return;
        removeLocal();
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

export function createToolDocuments(kinds, { api = null, autosaveMs = DEFAULT_AUTOSAVE_MS } = {}) {
  let nextId = 1;
  let nextKey = 1;
  const newId = (kindName) => `${kindName}-${nextId++}`;
  const newKey = (kindName) => `${kindName}-slot-${nextKey++}`;

  const mode = writable(api ? "persisted" : "memory");
  let project = null;
  let loadEpoch = 0;

  const collections = Object.fromEntries(
    Object.entries(kinds).map(([name, kind]) => [
      name,
      createCollection(name, kind, {
        newId,
        newKey,
        api,
        getMode: () => get(mode),
        autosaveMs,
      }),
    ]),
  );

  const openCounts = derived([mode, ...Object.values(collections)], ([currentMode, ...states]) =>
    Object.fromEntries(
      Object.keys(collections).map((name, i) => [
        name,
        states[i].items.filter((doc) =>
          currentMode === "memory"
            ? !kinds[name].isEmpty(doc)
            : Boolean(doc.dirty || doc.saveError || doc.conflict || doc.detached),
        ).length,
      ]),
    ),
  );

  return {
    mode: { subscribe: mode.subscribe },
    kind(name) {
      const collection = collections[name];
      if (!collection) throw new Error(`unknown tool document kind: ${name}`);
      return collection;
    },
    openCounts,
    clear() {
      loadEpoch++;
      project = null;
      mode.set(api ? "persisted" : "memory");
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
    async flushAll() {
      await Promise.all(Object.values(collections).map((c) => c.flushAll()));
    },
    // Retained for standalone in-memory callers and existing unit tests.
    useProject(path) {
      if (path === project) return;
      project = path;
      for (const collection of Object.values(collections)) collection.reset();
    },
  };
}
