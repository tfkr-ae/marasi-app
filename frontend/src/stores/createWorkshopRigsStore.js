// Multi-file Rig authoring store for Workshop → Rigs:
// - Loads package source files via `GET /rigs/{id}/files` across all statuses
//   (`enabled`, `disabled`, `untrusted`, `error`) without starting a Lua VM
// - Holds unsaved dirty buffers in memory per rig per window (`dirtyCount` -> Go guard)
// - Enforces the approved-vs-untrusted save trust model (ADR 2026-12-29):
//     * Approved / Workshop-created rigs: POST /rigs `{ files, replace: true, approve: true }`
//       + automatic local device HTML approval when an interface is declared
//     * Untrusted rigs: POST /rigs `{ files, replace: true, await_approval: true }`
//       (never executes Lua or approves HTML)
// - Handles external `rig.updated` SSE events (silent auto-refresh when clean;
//   conflict notice when dirty) and `409 rig_changed` conflicts with Reload / Overwrite
// - Supports `+ New Rig` starter templates, file CRUD, binary asset upload,
//   minified HTML unlock per session, `.marasi-rig` export, and mobile file-bar switching.
import { derived, get, writable } from "svelte/store";
import { openableInterface } from "../lib/extensions/interface/manifest.js";
import { encodeBase64Bytes } from "../lib/service/bytes.js";
import { isSuperseded, serviceErrorMessage } from "../lib/service/errors.js";
import {
  cloneFiles,
  defaultContentForNewFile,
  dirtyPathsOf,
  isBinaryFileEntry,
  isProtectedFile,
  isReadOnlyFile,
  looksLikeMinifiedHtml,
  sameFileEntry,
  serializeFilesForSave,
  sortRigFilePaths,
  validateRigFilePath,
} from "../lib/workshop/rigFiles.js";
import { buildNewRigFiles } from "../lib/workshop/rigTemplates.js";

const isTrustedStatus = (status) => status === "enabled" || status === "disabled";

function pickInitialFile(files, preferred = null) {
  if (preferred && Object.hasOwn(files, preferred)) return preferred;
  for (const candidate of ["hooks.lua", "routes.lua", "assets/web/index.html", "manifest.json"]) {
    if (Object.hasOwn(files, candidate)) return candidate;
  }
  const ordered = sortRigFilePaths(Object.keys(files));
  return ordered[0] ?? null;
}

function hasCaseCollision(files, targetPath, ignorePath = null) {
  const lower = targetPath.toLowerCase();
  for (const key of Object.keys(files)) {
    if (ignorePath && key === ignorePath) continue;
    if (key.toLowerCase() === lower) return key;
  }
  return null;
}

function exportFilename(rig) {
  const raw = (rig?.packageId || rig?.name || "rig")
    .replaceAll("/", "-")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${raw || "rig"}.marasi-rig`;
}

export function createWorkshopRigsStore({
  extensions,
  interfaceApprovals,
  interfacesAllowed,
  saveFileAs,
}) {
  const initial = () => ({
    selectedRigId: null,
    workbenchTab: "preview", // "preview" | "routes" | "console"
    mobileTab: "code", // "code" | "preview" | "routes" | "console"
    sessions: {},
  });

  const store = writable(initial());
  let generation = 0;

  function patchSession(rigId, fn) {
    store.update((state) => {
      const current = state.sessions[rigId];
      if (!current) return state;
      const next = fn(current);
      if (next === current) return state;
      return { ...state, sessions: { ...state.sessions, [rigId]: next } };
    });
  }

  function isSessionDirty(session) {
    if (!session || session.loading) return false;
    return dirtyPathsOf(session.baseFiles, session.files, session.readonlyFiles).size > 0;
  }

  async function approveSavedInterface(savedRig, filesMap) {
    if (!interfaceApprovals || !get(interfacesAllowed)) return;
    let manifest = savedRig?.manifest ?? null;
    if (!manifest && typeof filesMap?.["manifest.json"] === "string") {
      try {
        manifest = JSON.parse(filesMap["manifest.json"]);
      } catch {
        manifest = null;
      }
    }
    const found = openableInterface(manifest);
    if (!found) return;
    const html = filesMap?.[found.ui];
    if (typeof html === "string") {
      await interfaceApprovals.approve(
        {
          packageId: savedRig.packageId || manifest.id,
          permissions: savedRig.permissions ?? manifest.permissions ?? [],
          background: found.background,
        },
        html,
      );
      return;
    }
    if (savedRig) interfaceApprovals.cover({ ...savedRig, manifest });
  }

  async function loadRig(rigId, { force = false, preferredFile = null } = {}) {
    if (!rigId) return null;
    const existing = get(store).sessions[rigId];
    if (existing && !force) {
      if (existing.loading) return existing;
      if (preferredFile && Object.hasOwn(existing.files, preferredFile)) {
        patchSession(rigId, (s) => ({ ...s, selectedFile: preferredFile }));
      }
      return existing;
    }

    const run = generation;
    store.update((state) => ({
      ...state,
      sessions: {
        ...state.sessions,
        [rigId]: existing
          ? { ...existing, loading: true, loadError: "" }
          : {
              id: rigId,
              loading: true,
              loadError: "",
              packageId: "",
              status: "disabled",
              baseDigest: "",
              baseToken: "",
              baseFiles: {},
              readonlyFiles: ["index.json"],
              files: {},
              selectedFile: preferredFile,
              unlockedMinified: [],
              saving: false,
              saveError: "",
              externalChange: false,
              conflict: false,
              removedExternally: false,
              latestToken: null,
              trustedInSession: false,
            },
      },
    }));

    try {
      const data = await extensions.files(rigId);
      if (run !== generation) return null;
      const baseFiles = cloneFiles(data.files);
      const files = cloneFiles(data.files);
      const prevSelected = force ? null : existing?.selectedFile;
      const selectedFile = pickInitialFile(files, preferredFile ?? prevSelected);
      const trustedInSession =
        isTrustedStatus(data.status) || Boolean(existing?.trustedInSession && data.status !== "untrusted");
      const nextSession = {
        id: rigId,
        loading: false,
        loadError: "",
        packageId: data.packageId,
        status: data.status,
        baseDigest: data.digest,
        baseToken: data.token,
        baseFiles,
        readonlyFiles: data.readonlyFiles,
        files,
        selectedFile,
        unlockedMinified: existing?.unlockedMinified ?? [],
        saving: false,
        saveError: "",
        externalChange: false,
        conflict: false,
        removedExternally: false,
        latestToken: data.token,
        trustedInSession,
      };
      store.update((state) => ({
        ...state,
        sessions: { ...state.sessions, [rigId]: nextSession },
      }));
      return nextSession;
    } catch (err) {
      if (run !== generation || isSuperseded(err)) return null;
      const message = serviceErrorMessage(err, "Failed to load rig files");
      patchSession(rigId, (s) => ({ ...s, loading: false, loadError: message }));
      return null;
    }
  }

  const view = derived([store, extensions], ([state, extState]) => {
    const installed = extState.installed ?? [];
    const picked =
      installed.find((r) => r.id === state.selectedRigId) ??
      extState.selected ??
      installed[0] ??
      null;
    const selectedRig =
      picked && extState.selected?.id === picked.id ? extState.selected : picked;
    const session = selectedRig ? state.sessions[selectedRig.id] ?? null : null;

    const dirtyRigIds = [];
    for (const [rigId, sess] of Object.entries(state.sessions)) {
      if (isSessionDirty(sess)) dirtyRigIds.push(rigId);
    }

    const dirtyPaths = session
      ? dirtyPathsOf(session.baseFiles, session.files, session.readonlyFiles)
      : new Set();
    const orderedPaths = session ? sortRigFilePaths(Object.keys(session.files)) : [];
    const activeFile = session?.selectedFile ?? null;
    const activeEntry = activeFile && session ? session.files[activeFile] : null;
    const activeFileIsBinary = isBinaryFileEntry(activeEntry);
    const activeFileIsReadOnly = activeFile
      ? isReadOnlyFile(activeFile, session?.readonlyFiles)
      : false;
    const activeFileMinified =
      Boolean(activeFile) &&
      !activeFileIsBinary &&
      looksLikeMinifiedHtml(activeFile, activeEntry);
    const activeFileMinifiedLocked =
      activeFileMinified && !(session?.unlockedMinified ?? []).includes(activeFile);

    return {
      ...state,
      selectedRig,
      session,
      dirtyRigIds,
      dirtyCount: dirtyRigIds.length,
      dirtyPaths,
      isDirty: dirtyPaths.size > 0,
      orderedPaths,
      activeFile,
      activeEntry,
      activeFileIsBinary,
      activeFileIsReadOnly,
      activeFileMinified,
      activeFileMinifiedLocked,
    };
  });

  return {
    subscribe: view.subscribe,

    clear() {
      generation++;
      const current = get(store);
      store.set({
        ...initial(),
        workbenchTab: current.workbenchTab,
        mobileTab: current.mobileTab,
      });
    },

    setWorkbenchTab: (tab) => store.update((s) => ({ ...s, workbenchTab: tab })),
    setMobileTab: (tab) => store.update((s) => ({ ...s, mobileTab: tab })),

    async selectRig(rigId, { file = null } = {}) {
      if (!rigId) return null;
      store.update((s) => ({ ...s, selectedRigId: rigId }));
      if (get(extensions).selected?.id !== rigId) {
        extensions.select(rigId);
      }
      return loadRig(rigId, { force: false, preferredFile: file });
    },

    /** Force-reloads a rig's files from the project, discarding local dirty edits and clearing conflict state. */
    async reloadRig(rigId) {
      return loadRig(rigId, { force: true });
    },

    selectFile(rigId, path) {
      patchSession(rigId, (s) => {
        if (!Object.hasOwn(s.files, path)) return s;
        return { ...s, selectedFile: path };
      });
    },

    selectFileByIndex(rigId, index) {
      const session = get(store).sessions[rigId];
      if (!session) return false;
      const ordered = sortRigFilePaths(Object.keys(session.files));
      if (index < 0 || index >= ordered.length) return false;
      const target = ordered[index];
      patchSession(rigId, (s) => ({ ...s, selectedFile: target }));
      return true;
    },

    editFile(rigId, path, text) {
      const session = get(store).sessions[rigId];
      if (!session || !Object.hasOwn(session.files, path)) return false;
      if (isReadOnlyFile(path, session.readonlyFiles)) return false;
      if (isBinaryFileEntry(session.files[path])) return false;
      patchSession(rigId, (s) => {
        if (s.files[path] === text) return s;
        return {
          ...s,
          saveError: "",
          files: { ...s.files, [path]: String(text ?? "") },
        };
      });
      return true;
    },

    createFile(rigId, rawPath, initialContent = undefined) {
      const session = get(store).sessions[rigId];
      if (!session) return { ok: false, error: "Rig not loaded" };
      const check = validateRigFilePath(rawPath);
      if (!check.ok) return check;
      const collision = hasCaseCollision(session.files, check.path);
      if (collision) return { ok: false, error: `File already exists: ${collision}` };
      const content =
        initialContent !== undefined ? String(initialContent) : defaultContentForNewFile(check.path);
      patchSession(rigId, (s) => ({
        ...s,
        saveError: "",
        files: { ...s.files, [check.path]: content },
        selectedFile: check.path,
      }));
      return { ok: true, path: check.path };
    },

    renameFile(rigId, oldPath, rawNewPath) {
      const session = get(store).sessions[rigId];
      if (!session || !Object.hasOwn(session.files, oldPath)) {
        return { ok: false, error: "File not found" };
      }
      if (isProtectedFile(oldPath) || isReadOnlyFile(oldPath, session.readonlyFiles)) {
        return { ok: false, error: `${oldPath} cannot be renamed` };
      }
      const check = validateRigFilePath(rawNewPath);
      if (!check.ok) return check;
      if (check.path === oldPath) return { ok: true, path: oldPath };
      const collision = hasCaseCollision(session.files, check.path, oldPath);
      if (collision) return { ok: false, error: `File already exists: ${collision}` };

      patchSession(rigId, (s) => {
        const nextFiles = { ...s.files };
        const value = nextFiles[oldPath];
        delete nextFiles[oldPath];
        nextFiles[check.path] = value;
        const unlocked = s.unlockedMinified.map((p) => (p === oldPath ? check.path : p));
        return {
          ...s,
          saveError: "",
          files: nextFiles,
          selectedFile: s.selectedFile === oldPath ? check.path : s.selectedFile,
          unlockedMinified: unlocked,
        };
      });
      return { ok: true, path: check.path };
    },

    deleteFile(rigId, path) {
      const session = get(store).sessions[rigId];
      if (!session || !Object.hasOwn(session.files, path)) {
        return { ok: false, error: "File not found" };
      }
      if (isProtectedFile(path) || isReadOnlyFile(path, session.readonlyFiles)) {
        return { ok: false, error: `${path} cannot be deleted` };
      }
      patchSession(rigId, (s) => {
        const nextFiles = { ...s.files };
        delete nextFiles[path];
        let nextSelected = s.selectedFile;
        if (nextSelected === path) {
          nextSelected = pickInitialFile(nextFiles);
        }
        return {
          ...s,
          saveError: "",
          files: nextFiles,
          selectedFile: nextSelected,
          unlockedMinified: s.unlockedMinified.filter((p) => p !== path),
        };
      });
      return { ok: true };
    },

    uploadBinaryAsset(rigId, rawPath, { mimeType = "application/octet-stream", sizeBytes = 0, base64 = "" }) {
      const session = get(store).sessions[rigId];
      if (!session) return { ok: false, error: "Rig not loaded" };
      const check = validateRigFilePath(rawPath);
      if (!check.ok) return check;
      if (!check.path.startsWith("assets/")) {
        return { ok: false, error: "Binary assets must be placed under assets/" };
      }
      const entry = {
        encoding: "base64",
        mime_type: mimeType || "application/octet-stream",
        size_bytes: Number(sizeBytes) || 0,
        content: String(base64 ?? ""),
      };
      patchSession(rigId, (s) => ({
        ...s,
        saveError: "",
        files: { ...s.files, [check.path]: entry },
        selectedFile: check.path,
      }));
      return { ok: true, path: check.path };
    },

    unlockMinified(rigId, path) {
      patchSession(rigId, (s) => {
        if (s.unlockedMinified.includes(path)) return s;
        return { ...s, unlockedMinified: [...s.unlockedMinified, path] };
      });
    },

    revertRig(rigId) {
      patchSession(rigId, (s) => {
        const nextFiles = cloneFiles(s.baseFiles);
        const nextSelected = Object.hasOwn(nextFiles, s.selectedFile)
          ? s.selectedFile
          : pickInitialFile(nextFiles);
        return {
          ...s,
          files: nextFiles,
          selectedFile: nextSelected,
          saveError: "",
          conflict: false,
          externalChange: false,
        };
      });
    },

    /**
     * Re-checks open rig sessions against the server (e.g. after a stream reset):
     * refreshes clean sessions in place, marks dirty sessions with `externalChange`
     * if digest/token changed, or marks/removes sessions whose rig was deleted.
     */
    async resync() {
      const run = generation;
      const ids = Object.keys(get(store).sessions);
      for (const rigId of ids) {
        if (run !== generation) return;
        const before = get(store).sessions[rigId];
        if (!before || before.loading || before.saving) continue;
        try {
          const fresh = await extensions.files(rigId);
          if (run !== generation) return;
          const current = get(store).sessions[rigId];
          if (!current || current.loading || current.saving) continue;
          const nextTrusted = isTrustedStatus(fresh.status)
            ? true
            : fresh.status === "untrusted"
              ? false
              : Boolean(current.trustedInSession);
          const changed =
            (Boolean(fresh.digest) && fresh.digest !== current.baseDigest) ||
            (Boolean(fresh.token) && Boolean(current.baseToken) && fresh.token !== current.baseToken);

          if (isSessionDirty(current)) {
            patchSession(rigId, (s) => ({
              ...s,
              status: fresh.status,
              latestToken: fresh.token,
              trustedInSession: nextTrusted,
              ...(changed ? { externalChange: true, conflict: true } : {}),
            }));
          } else {
            const nextBase = cloneFiles(fresh.files);
            const nextWorking = cloneFiles(fresh.files);
            const nextSelected = Object.hasOwn(nextWorking, current.selectedFile)
              ? current.selectedFile
              : pickInitialFile(nextWorking);
            patchSession(rigId, (s) => ({
              ...s,
              status: fresh.status,
              packageId: fresh.packageId,
              baseDigest: fresh.digest,
              baseToken: fresh.token,
              latestToken: fresh.token,
              baseFiles: nextBase,
              files: nextWorking,
              readonlyFiles: fresh.readonlyFiles,
              selectedFile: nextSelected,
              conflict: false,
              externalChange: false,
              removedExternally: false,
              trustedInSession: nextTrusted,
            }));
          }
        } catch (err) {
          if (run !== generation || isSuperseded(err)) return;
          if (err?.code === "not_found" || err?.code === "rig_removed") {
            const current = get(store).sessions[rigId];
            if (!current) continue;
            if (isSessionDirty(current)) {
              patchSession(rigId, (s) => ({ ...s, removedExternally: true, conflict: true }));
            } else {
              store.update((state) => {
                const sessions = { ...state.sessions };
                delete sessions[rigId];
                return { ...state, sessions };
              });
            }
          }
        }
      }
    },

    /**
     * Saves the rig's in-memory files via JSON `POST /rigs`:
     * - Approved / Workshop-created rigs (`enabled` / `disabled`, or created/approved
     *   in this session): `replace: true, approve: true` plus local device HTML approval.
     * - `untrusted` or untrusted `error` rigs: `replace: true, await_approval: true`
     *   (never runs Lua or approves HTML).
     * - Refuses in-place `manifest.json` `id` (`package_id`) changes locally.
     * - Preserves concurrent keystrokes typed while `saveRig` is in flight as dirty edits.
     * - Handles `409 rig_changed` conflicts cleanly without losing local edits.
     */
    async saveRig(rigId, { overwrite = false } = {}) {
      const session = get(store).sessions[rigId];
      if (!session || session.saving) return { saved: false };

      // Refuse in-place `manifest.json` package ID changes before calling POST /rigs.
      if (typeof session.files["manifest.json"] === "string" && session.packageId) {
        let parsedManifest = null;
        try {
          parsedManifest = JSON.parse(session.files["manifest.json"]);
        } catch {
          // Let Marasi report JSON syntax errors on save.
        }
        if (
          parsedManifest &&
          typeof parsedManifest === "object" &&
          typeof parsedManifest.id === "string" &&
          parsedManifest.id.trim() !== session.packageId
        ) {
          const message = "Package ID cannot be changed in place";
          patchSession(rigId, (s) => ({ ...s, saveError: message }));
          return { saved: false, error: message };
        }
      }

      const rigSummary = get(extensions).installed.find((r) => r.id === rigId);
      const currentStatus = rigSummary?.status ?? session.status;
      // Only hot-reload rigs already approved (`enabled` / `disabled`) or created/approved
      // in this Workshop session; an `error`-status rig from a shared project may be untrusted.
      const isApproved = isTrustedStatus(currentStatus) || Boolean(session.trustedInSession);
      const shouldHoldUntrusted = !isApproved;

      // If an external change arrived for a rig without a rig_token (disabled/untrusted/error),
      // stop before overwriting unless the user explicitly clicked Overwrite.
      if (!overwrite && session.externalChange && !session.baseToken) {
        patchSession(rigId, (s) => ({ ...s, conflict: true, saveError: "" }));
        return { saved: false, conflict: true };
      }

      const run = generation;
      patchSession(rigId, (s) => ({ ...s, saving: true, saveError: "" }));

      try {
        let rigToken = session.baseToken;
        if (overwrite) {
          // Fetch latest server rig_token so overwrite succeeds cleanly against current state.
          const latest = await extensions.files(rigId);
          if (run !== generation) return { saved: false };
          rigToken = latest.token ?? "";
        }

        const currentSession = get(store).sessions[rigId] ?? session;
        const submittedFiles = cloneFiles(currentSession.files);
        const submittedReadonly = currentSession.readonlyFiles;
        const payloadFiles = serializeFilesForSave(submittedFiles, submittedReadonly);
        let htmlApproved = false;
        const beforePut = !shouldHoldUntrusted
          ? async (shown) => {
              htmlApproved = true;
              await approveSavedInterface(shown, payloadFiles).catch((err) => {
                console.error("Approving saved rig interface failed:", err);
              });
            }
          : undefined;
        const saveOptions = shouldHoldUntrusted
          ? { replace: true, awaitApproval: true, rigToken }
          : { replace: true, approve: true, rigToken, beforePut };

        const saved = await extensions.saveFiles(payloadFiles, saveOptions);
        if (run !== generation) return { saved: false };

        // Fallback when a custom store stub does not invoke `beforePut`.
        if (!shouldHoldUntrusted && !htmlApproved) {
          await approveSavedInterface(saved, payloadFiles).catch((err) => {
            console.error("Approving saved rig interface failed:", err);
          });
        }

        // Refresh files to pick up auto-generated index.json, new digest, and new rig_token.
        const fresh = await extensions.files(saved.id || rigId);
        if (run !== generation) return { saved: false };
        const nextBase = cloneFiles(fresh.files);
        const nextWorking = cloneFiles(fresh.files);

        // Preserve any concurrent edits, additions, or deletions made while saveRig was in flight.
        const latestSession = get(store).sessions[rigId];
        const liveFiles = latestSession?.files ?? submittedFiles;
        for (const [path, liveEntry] of Object.entries(liveFiles)) {
          if (isReadOnlyFile(path, fresh.readonlyFiles)) continue;
          if (!Object.hasOwn(submittedFiles, path) || !sameFileEntry(liveEntry, submittedFiles[path])) {
            nextWorking[path] = isBinaryFileEntry(liveEntry) ? { ...liveEntry } : String(liveEntry ?? "");
          }
        }
        for (const path of Object.keys(submittedFiles)) {
          if (isReadOnlyFile(path, submittedReadonly) || isReadOnlyFile(path, fresh.readonlyFiles)) continue;
          if (!Object.hasOwn(liveFiles, path)) {
            delete nextWorking[path];
          }
        }

        const prevSelected = latestSession?.selectedFile;
        const nextSelected = Object.hasOwn(nextWorking, prevSelected)
          ? prevSelected
          : pickInitialFile(nextWorking);

        patchSession(rigId, (s) => ({
          ...s,
          saving: false,
          saveError: "",
          status: fresh.status,
          packageId: fresh.packageId,
          baseDigest: fresh.digest,
          baseToken: fresh.token,
          latestToken: fresh.token,
          baseFiles: nextBase,
          files: nextWorking,
          readonlyFiles: fresh.readonlyFiles,
          selectedFile: nextSelected,
          conflict: false,
          externalChange: false,
          removedExternally: false,
          trustedInSession: !shouldHoldUntrusted || isTrustedStatus(fresh.status),
        }));

        return { saved: true, rig: saved, untrusted: shouldHoldUntrusted };
      } catch (err) {
        if (run !== generation || isSuperseded(err)) {
          patchSession(rigId, (s) => ({ ...s, saving: false }));
          return { saved: false };
        }
        if (err?.code === "rig_changed") {
          patchSession(rigId, (s) => ({
            ...s,
            saving: false,
            conflict: true,
            externalChange: true,
            saveError: "",
          }));
          return { saved: false, conflict: true };
        }
        const message = serviceErrorMessage(err, "Failed to save rig");
        patchSession(rigId, (s) => ({ ...s, saving: false, saveError: message }));
        return { saved: false, error: message };
      }
    },

    /** Creates a new Rig from a starter template, installs it immediately as approved, and selects it. */
    async createRig({ template, name, packageId, description = "" }) {
      const run = generation;
      const built = buildNewRigFiles({ template, name, packageId, description });
      let htmlApproved = false;
      const created = await extensions.saveFiles(built.files, {
        approve: true,
        beforePut: async (shown) => {
          htmlApproved = true;
          await approveSavedInterface(shown, built.files).catch((err) => {
            console.error("Approving new rig interface failed:", err);
          });
        },
      });
      if (run !== generation) return null;
      if (!htmlApproved) {
        await approveSavedInterface(created, built.files).catch((err) => {
          console.error("Approving new rig interface failed:", err);
        });
        if (run !== generation) return null;
      }
      await extensions.reload().catch(() => {});
      if (run !== generation) return null;
      store.update((s) => ({ ...s, selectedRigId: created.id }));
      extensions.select(created.id);
      await loadRig(created.id, { force: true, preferredFile: built.initialFile });
      if (run !== generation) return null;
      patchSession(created.id, (s) => ({ ...s, trustedInSession: true }));
      return created;
    },

    /** Exports the rig as a `.marasi-rig` zip via `GET /rigs/{id}/archive` and native save dialog. */
    async exportRig(rigId) {
      const rig = get(extensions).installed.find((r) => r.id === rigId);
      const bytes = await extensions.archive(rigId);
      const filename = exportFilename(rig);
      const base64 = encodeBase64Bytes(bytes);
      if (saveFileAs) {
        return saveFileAs(
          "Export Rig Package",
          filename,
          "Marasi Rig (*.marasi-rig)",
          "*.marasi-rig",
          base64,
        );
      }
      return "";
    },

    /**
     * Handles external `rig.updated` / `rig.enabled` / `rig.added` SSE events:
     * - Clean rigs silently auto-refresh their files when digest changes.
     * - Dirty rigs keep their local edits and surface a conflict notice.
     */
    async onRigChanged(event) {
      if (!event?.id) return;
      const session = get(store).sessions[event.id];
      if (!session || session.saving || session.loading) return;

      const nextDigest = event.digest ?? "";
      const nextToken = event.rig_token ?? "";
      const nextStatus = event.status ?? session.status;

      if (!nextDigest || nextDigest === session.baseDigest) {
        // Metadata/status-only change (e.g. enabled/disabled or approved) on the same digest.
        patchSession(event.id, (s) => ({
          ...s,
          status: nextStatus,
          latestToken: nextToken,
          trustedInSession: isTrustedStatus(nextStatus)
            ? true
            : nextStatus === "untrusted"
              ? false
              : s.trustedInSession,
          ...(isSessionDirty(s) ? {} : { baseToken: nextToken }),
        }));
        return;
      }

      if (isSessionDirty(session)) {
        patchSession(event.id, (s) => ({
          ...s,
          status: nextStatus,
          externalChange: true,
          conflict: true,
          latestToken: nextToken,
          trustedInSession: isTrustedStatus(nextStatus)
            ? true
            : nextStatus === "untrusted"
              ? false
              : s.trustedInSession,
        }));
      } else {
        await loadRig(event.id, { force: true });
      }
    },

    onRigRemoved(event) {
      if (!event?.id) return;
      const session = get(store).sessions[event.id];
      if (!session) return;
      if (isSessionDirty(session)) {
        patchSession(event.id, (s) => ({ ...s, removedExternally: true, conflict: true }));
      } else {
        store.update((state) => {
          const sessions = { ...state.sessions };
          delete sessions[event.id];
          return { ...state, sessions };
        });
      }
    },
  };
}
