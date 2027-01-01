// The app's tool documents (toolDocuments.js): backed by Marasi's project
// document store under owner client / marasi-app (falling back to in-memory
// mode on older services that return 404), registered with projectData, and
// reported to Go so switching projects, closing windows, or quitting flushes
// pending saves first and asks only while unsaved work remains.
import { get } from "svelte/store";
import {
  SetOpenToolDocuments,
  SetPendingToolDocuments,
  SetToolDocumentsMode,
} from "../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../service/index.js";
import { projectData } from "../../stores/projectData.js";
import { createToolDocumentsApi } from "../../stores/toolDocumentsApi.js";
import { createToolDocuments, drawingKind, recipeKind } from "./toolDocuments.js";
import { FALLBACK_VIEWPORT, createDrawingCards } from "./drawingCards.js";

/** Go's window event asking this window to flush pending tool-document saves. */
export const TOOL_DOCUMENTS_FLUSH_EVENT = "tool-documents-flush";

export const toolDocuments = createToolDocuments(
  { drawing: drawingKind, recipe: recipeKind },
  { api: createToolDocumentsApi(service) },
);

export const drawings = toolDocuments.kind("drawing");
export const recipes = toolDocuments.kind("recipe");

// The canvas's size when the Excalidraw page last showed it, for placing a
// card on a drawing that isn't on screen (Add to Drawing).
let canvasSize = null;
export const setCanvasSize = (size) => {
  canvasSize = size;
};

/**
 * Ensures the current project's tool documents metadata has finished loading.
 * Resolves to `false` if the project cleared or switched while loading.
 */
export async function ensureToolDocumentsLoaded() {
  const project = projectData.bind();
  await projectData.ensureLoaded("tool-documents");
  return project.live();
}

export const drawingCards = createDrawingCards(drawings, {
  viewport: () =>
    canvasSize ??
    (typeof window === "undefined" ? FALLBACK_VIEWPORT : { width: window.innerWidth, height: window.innerHeight }),
  ensureReady: ensureToolDocumentsLoaded,
});

projectData.register("tool-documents", {
  clear: toolDocuments.clear,
  load: toolDocuments.load,
  resync: toolDocuments.resync,
  defer: "demand",
});

service.on("document.created", toolDocuments.onDocumentCreated);
service.on("document.updated", toolDocuments.onDocumentUpdated);
service.on("document.deleted", toolDocuments.onDocumentDeleted);
service.on("stream.open", toolDocuments.onStreamOpen);

export const onRemoteToolDocumentDeleted = toolDocuments.onRemoteDeleted;
export const onRemoteToolDocumentRenamed = toolDocuments.onRemoteRenamed;

// Keeps Go told how many unsaved (or in-memory fallback) documents of each
// kind there are, whether the window is in legacy in-memory fallback mode, and
// whether any flushable saves are pending. Registers a report sync hook so
// `saveBeforeLeaving()` awaits pushing the updated counts to Go before
// returning. Returns the unsubscribe function.
export function reportOpenToolDocuments() {
  const reportedCounts = {};
  let reportedInMemory = null;
  let reportedPending = null;
  const inflight = new Set();

  const track = (promise) => {
    inflight.add(promise);
    promise.finally(() => inflight.delete(promise));
    return promise;
  };

  const pushCounts = (counts) => {
    for (const [kind, count] of Object.entries(counts)) {
      if (reportedCounts[kind] === count) continue;
      reportedCounts[kind] = count;
      track(
        SetOpenToolDocuments(kind, count).catch((err) => console.error(`reporting open ${kind}s:`, err)),
      );
    }
  };

  const pushMode = (currentMode) => {
    const inMemory = currentMode === "memory";
    if (reportedInMemory === inMemory) return;
    reportedInMemory = inMemory;
    track(
      SetToolDocumentsMode(inMemory).catch((err) => console.error("reporting tool document mode:", err)),
    );
  };

  const pushPending = (pending) => {
    const flag = Boolean(pending);
    if (reportedPending === flag) return;
    reportedPending = flag;
    track(
      SetPendingToolDocuments(flag).catch((err) => console.error("reporting pending tool documents:", err)),
    );
  };

  const stopCounts = toolDocuments.openCounts.subscribe(pushCounts);
  const stopMode = toolDocuments.mode.subscribe(pushMode);
  const stopPending = toolDocuments.pendingSaves.subscribe(pushPending);

  toolDocuments.setReportSync(async () => {
    pushMode(get(toolDocuments.mode));
    pushCounts(get(toolDocuments.openCounts));
    pushPending(get(toolDocuments.pendingSaves));
    if (inflight.size) await Promise.all([...inflight]);
  });

  return () => {
    toolDocuments.setReportSync(null);
    stopCounts();
    stopMode();
    stopPending();
  };
}
