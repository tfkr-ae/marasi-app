// The pair editor menu: one right-click menu for every editor that shows a
// request or response. EditorSelectionMenu.svelte opens it; this module
// says what it holds. A page marks the element around its pair editors
// with `use:pairMenu={provider}`, and a right-click in an editor inside it
// asks the nearest provider for the pair's own actions, which follow the
// selection's (Copy, Send to CyberChef) and the header's (Hide) items.
//
// A provider is a function returning null (no pair on show) or
//   { items, run(action), title, detail? }
// `items` are in the row menu's shape (ledger/rowMenu.js), the page's own
// menu for that pair (the Ledger's row menu, a launchpad entry's, …);
// `run` runs one of their actions; `title` and `detail` head the menu when
// there is no selection or header to name.

const providers = new WeakMap();
const MARK = "data-pair-menu";

/** Svelte action: `provider` gives the pair actions for editors inside `node`. */
export function pairMenu(node, provider) {
  providers.set(node, provider);
  node.setAttribute(MARK, "");
  return {
    update(next) {
      providers.set(node, next);
    },
    destroy() {
      providers.delete(node);
      node.removeAttribute(MARK);
    },
  };
}

/**
 * The pair menu for a right-click on `target`: the nearest marked
 * element's provider's answer, or null when there is none or it has no
 * pair on show.
 */
export function pairMenuAt(target, lookup = (el) => providers.get(el)) {
  let el = target?.closest?.(`[${MARK}]`);
  while (el) {
    const provider = lookup(el);
    if (typeof provider === "function") {
      const menu = provider();
      if (menu?.items?.length) return menu;
      return null;
    }
    el = el.parentElement?.closest?.(`[${MARK}]`);
  }
  return null;
}

/**
 * `items` with every action wrapped as { type: "pair", action }, so the
 * editor menu tells the page's actions from its own (both have a "copy").
 * Submenus and swatch rows are wrapped too.
 */
export function wrapPairActions(items) {
  return (items ?? []).map((item) => {
    if (!item || item === "sep" || item.heading) return item;
    const out = { ...item, id: `pair-${item.id}` };
    if (item.action) out.action = { type: "pair", action: item.action };
    if (item.sub) out.sub = wrapPairActions(item.sub);
    if (item.swatches) out.swatches = wrapPairActions(item.swatches);
    return out;
  });
}

/**
 * The whole menu: the editor's own items (editorMenuFor), then a divider and
 * the pair's, wrapped. When the editor already offers Send to CyberChef for
 * selected text, the pair's Send to CyberChef is dropped so the menu never
 * lists two identical Send to CyberChef items (one for the selection and one
 * for the whole request).
 */
export function withPairItems(editorItems, pairItems) {
  const hasEditorChef = (editorItems ?? []).some((item) => item?.id === "chef");
  const filtered = hasEditorChef
    ? (pairItems ?? []).filter((item) => item?.id !== "chef")
    : pairItems;
  const pair = wrapPairActions(filtered);
  if (!pair.length) return editorItems;
  return [...editorItems, ...(editorItems.length ? ["sep"] : []), ...pair];
}
