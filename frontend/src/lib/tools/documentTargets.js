// The Add to Drawing and Send to CyberChef submenus of the row and entry
// menus (ledger/rowMenu.js, launchpad/entryMenu.js) and the editor
// selection menu: New <noun>, then every document of the kind, as Send to
// Launchpad offers New launchpad and the launchpads. Plain functions, so
// they load under node.
//
// Each leaf's action is `action` with `target`: a document id, or "new".

/**
 * A submenu item `{ id, label, icon, sub }` over `documents`, a toolDocuments
 * collection's state ({ items, openId }). `noun` words New ("drawing");
 * `actionId` goes on the open document's item, which the action's shortcut
 * reaches; `off` is a hint that disables the whole submenu; `defaultTarget`
 * sets the parent item's own click action (`{ ...action, target: defaultTarget }`),
 * as Send to Launchpad runs New launchpad when clicked directly.
 */
function documentTargetItem({ id, label, icon, noun, documents, action, actionId, off = null, defaultTarget = null }) {
  const items = documents?.items ?? [];
  const openId = documents?.openId ?? items[0]?.id;
  return {
    id,
    label,
    icon,
    ...(off ? { disabled: true, hint: off } : {}),
    ...(defaultTarget != null ? { action: { ...action, target: defaultTarget } } : {}),
    sub: [
      { id: `${id}-new`, label: `New ${noun}`, icon: "plus", action: { ...action, target: "new" } },
      ...(items.length ? ["sep"] : []),
      ...items.map((doc) => ({
        id: `${id}-${doc.id}`,
        label: doc.name,
        ...(doc.id === openId ? { count: "open", actionId } : {}),
        action: { ...action, target: doc.id },
      })),
    ],
  };
}

/** Add to Drawing submenu item over `documents` (drawings). */
export const drawingTargetItem = (options) =>
  documentTargetItem({ id: "drawing", label: "Add to Drawing", icon: "shapes", noun: "drawing", ...options });

/** Send to CyberChef submenu item over `documents` (recipes); clicking the parent creates a new recipe. */
export const chefTargetItem = (options) =>
  documentTargetItem({ id: "chef", label: "Send to CyberChef", icon: "cooking-pot", noun: "recipe", defaultTarget: "new", ...options });
