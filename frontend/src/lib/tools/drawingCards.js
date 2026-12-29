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
 * canvas's size in pixels for a drawing that isn't on screen.
 */
export function createDrawingCards(drawings, { viewport }) {
  const lastCards = new Map();

  const keyOf = (drawingId) => {
    const resolved = drawings.resolveId?.(drawingId) ?? drawingId;
    const doc = get(drawings).items.find((d) => d.id === resolved || d.clientKey === drawingId);
    return doc?.clientKey ?? resolved;
  };

  return {
    lastCardId: (drawingId) => lastCards.get(keyOf(drawingId)) ?? null,
    noteAdded(drawingId, elementId) {
      lastCards.set(keyOf(drawingId), elementId);
    },
    /**
     * Adds a card for `source` to drawing `target`'s stored scene, fetching
     * an unopened persisted drawing's body on demand first so existing
     * elements are preserved. `target` is a drawing id, "new" for a new
     * drawing (which opens), or null for the last-opened drawing. An id no
     * drawing has falls back to the last-opened one. `last` is a pair's row.
     * Returns `{ drawing, element }`, or `null` if the project changed while
     * loading.
     */
    async add(source, { last = null, target = null } = {}) {
      const resolvedTarget = target != null && target !== "new" ? (drawings.resolveId?.(target) ?? target) : target;
      let drawing =
        resolvedTarget === "new"
          ? drawings.create()
          : (resolvedTarget != null && get(drawings).items.find((doc) => doc.id === resolvedTarget)) ||
            drawings.current();
      if (!drawing) return null;
      if (drawing.loaded === false && drawings.ensureLoaded) {
        const project = drawings.bind?.();
        drawing = await drawings.ensureLoaded(drawing.id);
        if (!drawing || (project && !project.live())) return null;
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
