// The app's tool documents (toolDocuments.js): backed by Marasi's project
// document store under owner client / marasi-app (falling back to in-memory
// mode on older services that return 404), registered with projectData, and
// reported to Go so switching projects or quitting asks first while any
// document has unsaved work (or exists in memory in 404 fallback mode).
import { SetOpenToolDocuments } from "../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../service/index.js";
import { projectData } from "../../stores/projectData.js";
import { createToolDocumentsApi } from "../../stores/toolDocumentsApi.js";
import { createToolDocuments, drawingKind, recipeKind } from "./toolDocuments.js";
import { FALLBACK_VIEWPORT, createDrawingCards } from "./drawingCards.js";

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

export const drawingCards = createDrawingCards(drawings, {
  viewport: () =>
    canvasSize ??
    (typeof window === "undefined" ? FALLBACK_VIEWPORT : { width: window.innerWidth, height: window.innerHeight }),
});

projectData.register("tool-documents", {
  clear: toolDocuments.clear,
  load: toolDocuments.load,
  resync: toolDocuments.resync,
});

service.on("document.created", toolDocuments.onDocumentCreated);
service.on("document.updated", toolDocuments.onDocumentUpdated);
service.on("document.deleted", toolDocuments.onDocumentDeleted);

export const onRemoteToolDocumentDeleted = toolDocuments.onRemoteDeleted;
export const onRemoteToolDocumentRenamed = toolDocuments.onRemoteRenamed;

// Keeps Go told how many unsaved (or in-memory fallback) documents of each
// kind there are. Returns the unsubscribe function.
export function reportOpenToolDocuments() {
  const reported = {};
  return toolDocuments.openCounts.subscribe((counts) => {
    for (const [kind, count] of Object.entries(counts)) {
      if (reported[kind] === count) continue;
      reported[kind] = count;
      SetOpenToolDocuments(kind, count).catch((err) => console.error(`reporting open ${kind}s:`, err));
    }
  });
}
