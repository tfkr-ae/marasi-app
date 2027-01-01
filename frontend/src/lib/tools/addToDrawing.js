// Add to Drawing: the pair goes on a drawing as a card (the last-opened one,
// unless a menu picked another),
// carrying its row so it renders outside any loaded page, and a jump toast
// opens the drawing. The global action (its shortcut, ⌘K and the Ledger
// drawer's rail, which runs it through the dispatcher) is addOpenPairToDrawing;
// the Ledger row menu passes the row it was opened on.
import { goToRoute } from "../navigation.js";
import { get } from "svelte/store";
import { toastDone, toastJump } from "../toasts.js";
import { focusedPair, ledgerStore } from "../../stores/ledgerStore";
import { addPairCard } from "./drawingCards.js";
import { drawingCards, drawings } from "./documents.js";
import { toastDocumentError } from "./documentResolution.js";

/** global.add-to-drawing: the Ledger drawer's pair, while the Ledger is the page at `pathname`. */
export function addOpenPairToDrawing(toastStore, pathname) {
  return addPairToDrawing(toastStore, pathname.startsWith("/ledger") ? focusedPair(get(ledgerStore)) : null);
}

/**
 * Adds `pair` as a card on drawing `target` (a drawing id, "new", or null for
 * the last-opened drawing). The toast's Open opens that drawing.
 */
export function addPairToDrawing(toastStore, pair, target = null) {
  return addPairCard(
    { drawingCards, drawings, goToRoute, toastDone, toastJump, toastDocumentError },
    toastStore,
    pair,
    target,
  );
}
