// Adding cards to the open project's Drawings, from the Excalidraw page's
// Insert panel and from Add to Drawing on other pages. It remembers the card
// added last on each drawing, so the next goes under it (placeCard).
import { get } from "svelte/store";
import { newCardElement, placeCard } from "./cards.js";

/** The canvas's size in pixels to place cards in when the real one is unknown. */
export const FALLBACK_VIEWPORT = Object.freeze({ width: 1200, height: 800 });

/** The part of the scene a viewport of `size` shows at `appState`'s scroll and zoom. */
export function sceneView(appState, size) {
  const zoom = appState?.zoom?.value || 1;
  return {
    x: -(appState?.scrollX ?? 0),
    y: -(appState?.scrollY ?? 0),
    width: size.width / zoom,
    height: size.height / zoom,
  };
}

/**
 * `drawings` is the toolDocuments drawing collection. `viewport()` is the
 * canvas's size in pixels for a drawing that isn't on screen. Optional
 * `ensureReady()` awaits the project's initial tool-documents metadata load
 * (resolving to `false` if the project changed while loading).
 */
export function createDrawingCards(drawings, { viewport, ensureReady = null }) {
  const lastCards = new Map();

  const keyOf = (drawingId) => {
    const doc = drawings.find
      ? drawings.find(drawingId)
      : get(drawings).items.find((d) => d.id === drawingId || d.clientKey === drawingId);
    return doc?.clientKey ?? (drawings.resolveId?.(drawingId) ?? drawingId);
  };

  return {
    lastCardId: (drawingId) => lastCards.get(keyOf(drawingId)) ?? null,
    noteAdded(drawingId, elementId) {
      lastCards.set(keyOf(drawingId), elementId);
    },
    /**
     * Adds a card for `source` to drawing `target`'s stored scene, awaiting
     * the initial metadata load and fetching an unopened persisted drawing's
     * body on demand first so existing elements are preserved. `target` is a
     * drawing id, "new" for a new drawing (which opens), or null for the
     * last-opened drawing. An id no drawing has falls back to the last-opened
     * one. `last` is a pair's row. Returns `{ drawing, element }`, or `null`
     * if the project changed while loading.
     */
    async add(source, { last = null, target = null } = {}) {
      if (ensureReady) {
        const ready = await ensureReady();
        if (ready === false) return null;
      }
      let drawing =
        target === "new"
          ? drawings.create()
          : (target != null &&
              (drawings.find ? drawings.find(target) : get(drawings).items.find((doc) => doc.id === target))) ||
            drawings.current();
      if (!drawing) return null;
      if (drawing.loaded === false && drawings.ensureLoaded) {
        const project = drawings.bind?.();
        drawing = await drawings.ensureLoaded(drawing.id);
        if (!drawing || (project && !project.live())) return null;
        // Re-read the latest drawing state in case a concurrent add updated it while loading.
        drawing =
          (drawings.find ? drawings.find(drawing.id) : get(drawings).items.find((d) => d.id === drawing.id)) ??
          drawing;
      }
      const key = drawing.clientKey ?? drawing.id;
      const elements = drawing.scene?.elements ?? [];
      const viewAppState = drawings.viewport?.(drawing.id) ?? drawing.scene?.appState;
      const at = placeCard({
        elements,
        view: sceneView(viewAppState, viewport()),
        lastId: lastCards.get(key) ?? null,
      });
      const element = newCardElement(source, at, { last });
      drawings.change(drawing.id, {
        scene: { appState: {}, ...drawing.scene, elements: [...elements, element] },
      });
      lastCards.set(key, element.id);
      return { drawing, element };
    },
  };
}

/**
 * Adds `pair` to a drawing via `drawingCards.add`, flushes persistence when
 * supported, and only shows the success toast once the card is persisted or
 * present in memory mode.
 */
export async function addPairCard(
  { drawingCards, drawings, goToRoute, toastDone, toastJump, toastDocumentError },
  toastStore,
  pair,
  target = null,
) {
  if (!pair) {
    toastDone(toastStore, "Open a pair first");
    return null;
  }
  try {
    const added = await drawingCards.add({ kind: "pair", id: pair.ID }, { last: pair, target });
    if (!added) return null;
    const saved = drawings.flush ? await drawings.flush(added.drawing.id) : { ok: true };
    if (saved?.stale) return null;
    const drawing = drawings.find?.(added.drawing.id) ?? added.drawing;
    if (saved && !saved.ok) {
      if (saved.conflict || saved.detached) {
        toastJump(
          toastStore,
          `Added #${pair.Number} to ${drawing.name} (${saved.conflict ? "conflict" : "removed elsewhere"})`,
          "Open",
          () => {
            drawings.open(drawing.id);
            goToRoute("/excalidraw");
          },
        );
        return { ...added, drawing, saved };
      }
      toastDocumentError(toastStore, "Add to Drawing failed", saved.error ?? drawing?.saveError, "drawing");
      return null;
    }
    toastJump(toastStore, `Added #${pair.Number} to ${drawing.name}`, "Open", () => {
      drawings.open(drawing.id);
      goToRoute("/excalidraw");
    });
    return { ...added, drawing, saved };
  } catch (err) {
    toastDocumentError(toastStore, "Add to Drawing failed", err, "drawing");
    return null;
  }
}
