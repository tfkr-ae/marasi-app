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
export async function addPairToDrawing(toastStore, pair, target = null) {
  if (!pair) {
    toastDone(toastStore, "Open a pair first");
    return;
  }
  try {
    const added = await drawingCards.add({ kind: "pair", id: pair.ID }, { last: pair, target });
    if (!added) return;
    const { drawing } = added;
    toastJump(toastStore, `Added #${pair.Number} to ${drawing.name}`, "Open", () => {
      drawings.open(drawing.id);
      goToRoute("/excalidraw");
    });
  } catch (err) {
    toastDocumentError(toastStore, "Add to Drawing failed", err, "drawing");
  }
}
