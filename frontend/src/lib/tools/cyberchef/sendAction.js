// Send to CyberChef's app side: the editor tracker on the document, and
// sending, which queues the text for the CyberChef page and goes there.
// The pure parts are in send.js.
import { goToRoute } from "../../navigation.js";
import { chefInbox, editorTracker, pairInput, textOfEditor } from "./send.js";
import { recipes } from "../documents.js";
import { findEditorView, getEditorView, loadEditorView } from "../../lazyEditorView.js";

import { toastDone } from "../../toasts.js";

const findView = findEditorView;
const tracker = editorTracker(findView);

/** Starts tracking the last focused editor. Returns the stop function. */
export function trackEditors(doc = document) {
  const onFocusIn = (event) => {
    if (event.target?.closest?.(".cm-editor")) loadEditorView().catch(() => {});
    tracker.focused(event.target);
  };
  doc.addEventListener("focusin", onFocusIn, true);
  return () => doc.removeEventListener("focusin", onFocusIn, true);
}

const REFUSED = {
  query: "Not from the query editor",
  none: "Focus an editor first",
};

/**
 * Sends `result` (from textOfEditor) to CyberChef, or toasts why not.
 * Returns whether it was sent.
 */
function send(result, toastStore, target = null) {
  if (result.refused) {
    toastDone(toastStore, REFUSED[result.refused]);
    return false;
  }
  openRecipe(target);
  chefInbox.update((list) => [...list, result.entry ?? result.text]);
  goToRoute("/cyberchef");
  return true;
}

// Opens recipe `target` for a send: a recipe id, "new" for a new recipe,
// or null to keep the open one.
function openRecipe(target) {
  if (target === "new") recipes.create();
  else if (target != null) recipes.open(target);
}

/**
 * Sends `text` as it is, as a menu that already has the text does, into
 * recipe `target` (a recipe id, "new", or null for the open recipe).
 */
export const sendTextToChef = (text, toastStore, target = null) => send({ text }, toastStore, target);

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
  if (getEditorView()) return send(textOfEditor(el, findView), toastStore);
  loadEditorView()
    .then(() => send(textOfEditor(el, findView), toastStore))
    .catch(() => send({ refused: "none" }, toastStore));
  return true;
};
