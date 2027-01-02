// Send to CyberChef's app side: the editor tracker on the document, and
// sending, which queues the text for the CyberChef page and goes there.
// The pure parts are in send.js.
import { goToRoute } from "../../navigation.js";
import { chefInbox, createChefSender, editorTracker, pairInput, textOfEditor } from "./send.js";
import { ensureToolDocumentsLoaded, recipes } from "../documents.js";
import { findEditorView, getEditorView, loadEditorView } from "../../lazyEditorView.js";
import { toastDocumentError } from "../documentResolution.js";

import { toastDone } from "../../toasts.js";

const tracker = editorTracker(findEditorView);

/** Starts tracking the last focused editor. Returns the stop function. */
export function trackEditors() {
  const onFocusIn = (event) => {
    if (event.target?.closest?.(".cm-editor")) loadEditorView().catch(() => {});
    tracker.focused(event.target);
  };
  document.addEventListener("focusin", onFocusIn, true);
  return () => document.removeEventListener("focusin", onFocusIn, true);
}

/** Sends `result` (from textOfEditor) to CyberChef, or toasts why not. */
const send = createChefSender({
  recipes,
  inbox: chefInbox,
  ensureReady: ensureToolDocumentsLoaded,
  goToRoute,
  toastDone,
  toastError: toastDocumentError,
});

/**
 * Sends `text` as it is, as a menu that already has the text does, into
 * recipe `target` (a recipe id, "new", or null for the open recipe).
 */
export const sendTextToChef = (text, toastStore, target = null) => send({ text }, toastStore, target);

/**
 * Sends `text` into a new CyberChef recipe (optionally named `name`) and opens
 * `/cyberchef`. Used by rig interfaces (`marasi.ui.send_to_cyberchef`).
 */
export const sendToChef = (text, toastStore, { name } = {}) => send({ text, name }, toastStore, "new");

/**
 * Sends pair `pairId`'s request `raw` into recipe `target` as Insert puts it,
 * so its input tab records the pair as its source (the From bar).
 */
export const sendPairToChef = (pairId, raw, toastStore, target = null) =>
  send({ entry: pairInput(pairId, raw) }, toastStore, target);

/** Sends from the last focused editor (global.send-to-cyberchef). */
export const sendFocusedToChef = (toastStore) => send(tracker.text(), toastStore);

/** Sends from the editor inside `pane`, as a pane's own Send button does. */
export const sendPaneToChef = (pane, toastStore) => {
  const el = pane?.querySelector(".cm-editor");
  if (!el) return send({ refused: "none" }, toastStore);
  if (getEditorView()) return send(textOfEditor(el, findEditorView), toastStore);
  loadEditorView()
    .then(() => send(textOfEditor(el, findEditorView), toastStore))
    .catch(() => send({ refused: "none" }, toastStore));
};
