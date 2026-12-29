// Shared conflict/detached resolution actions and route-free error formatting
// for tool document views (Excalidraw Drawings and CyberChef Recipes).
import { writable } from "svelte/store";
import { isSuperseded, serviceErrorMessage } from "../service/errors.js";
import { toastError, toastWarning } from "../toasts.js";

/**
 * Formats a document-store error for a user-facing toast without raw HTTP
 * methods, route paths, status codes, or internal prefixes.
 */
export function formatDocumentError(err, kindName = null) {
  if (!err) return "";
  if (typeof err === "string") return err;
  if (
    typeof err.message === "string" &&
    typeof err.code === "string" &&
    typeof err.transient === "boolean"
  ) {
    return err.message;
  }
  if (err?.code === "attachment_too_large") {
    return kindName === "drawing"
      ? "Image exceeds 20 MiB limit"
      : kindName === "recipe"
        ? "Input exceeds 20 MiB limit"
        : "Attachment exceeds 20 MiB limit";
  }
  if (err?.code === "document_too_large") {
    return kindName === "drawing"
      ? "Drawing exceeds 5 MiB limit"
      : kindName === "recipe"
        ? "Recipe exceeds 5 MiB limit"
        : "Document exceeds 5 MiB limit";
  }
  if (err?.name === "ServiceError" || err?.status != null || err?.code != null) {
    return serviceErrorMessage(err, "");
  }
  return typeof err?.message === "string" ? err.message : String(err);
}

/**
 * Toasts a failed document action with route-free copy, quietly skipping
 * errors superseded by a connection change.
 */
export function toastDocumentError(toastStore, label, err, kindName = null) {
  if (!toastStore || isSuperseded(err)) return;
  const detail = formatDocumentError(err, kindName);
  return toastError(toastStore, detail ? `${label}: ${detail}` : label);
}

/**
 * Creates the conflict & detached-draft resolution handlers shared by
 * ExcalidrawView and CyberChefView, tracking which action is currently active
 * ("keep" | "theirs" | "copy" | "saveNew" | "discard" | null).
 */
export function createDocumentResolution({ documents, kindName, toastStore, getCurrent, flush = null }) {
  const activeAction = writable(null);
  let running = false;

  async function run(actionName, label, action, { flushBefore = false } = {}) {
    const initial = getCurrent();
    if (!initial || running) return;
    running = true;
    activeAction.set(actionName);
    try {
      if (flushBefore && flush) await flush();
      const targetId = getCurrent()?.id ?? initial.id;
      if (!targetId) return;
      const res = await action(targetId);
      if (res && !res.ok && res.error) {
        if (res.conflict) toastWarning(toastStore, "Changed again on another client");
        else if (!res.detached) toastDocumentError(toastStore, label, res.error, kindName);
      }
    } catch (err) {
      toastDocumentError(toastStore, label, err, kindName);
    } finally {
      running = false;
      activeAction.set(null);
    }
  }

  return {
    activeAction: { subscribe: activeAction.subscribe },
    keepMine: () => run("keep", "Keep mine failed", documents.keepMine, { flushBefore: true }),
    loadTheirs: () => run("theirs", "Load theirs failed", documents.loadTheirs),
    saveCopy: () => run("copy", "Save copy failed", documents.saveMineAsCopy, { flushBefore: true }),
    saveAsNew: () => run("saveNew", "Save as new failed", documents.saveDetachedAsNew, { flushBefore: true }),
    discardDetached() {
      const current = getCurrent();
      if (!current || running) return;
      running = true;
      activeAction.set("discard");
      try {
        documents.discardDetached(current.id);
      } finally {
        running = false;
        activeAction.set(null);
      }
    },
  };
}
