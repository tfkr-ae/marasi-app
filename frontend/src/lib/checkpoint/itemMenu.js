// The held item's menu for Checkpoint's editors (ItemWorkspace), as data in
// the shape of the Ledger's row menu (ledger/rowMenu.js), so the pair editor
// menu (pairEditorMenu.js) shows it after the selection's items. Its items
// are the item bar's buttons, Copy URL and Revert edit, with their
// shortcuts, and the extension actions on the item's pair. Plain functions, so they load under node.
//
// Actions:
//   { type: "forward", interceptResponse? }
//   { type: "drop" }
//   { type: "copy-url" }
//   { type: "revert" }
//   { type: "extension", extension, action }
import { extensionItems } from "../extensions/actionItems.js";
import { offersInterceptResponse } from "./items.js";

/**
 * The id of the stored pair held `item` belongs to, or null for a request,
 * which Marasi stores only once it is forwarded. A response is held under
 * its request's id.
 */
export const pairOfItem = (item) => (item.Type === "request" ? null : item.Type === "response" ? item.ID : (item.RequestID ?? null));

/**
 * The menu for held `item`. `blocked` is whether Forward waits on (or was
 * refused by) the edit's parse check, as the bar's buttons are; `dirty`
 * whether the item has edits to revert; `url` its URL (itemURL), "" while
 * unknown. `extensions` are the extension actions on offer.
 */
export function checkpointMenuFor(item, { blocked = false, dirty = false, url = "", extensions = [] } = {}) {
  if (!item) return [];
  const off = blocked ? { disabled: true, hint: "Fix the edit first" } : {};
  return [
    { id: "forward", label: "Forward", icon: "forward", actionId: "checkpoint.forward-intercepted", ...off, action: { type: "forward" } },
    ...(offersInterceptResponse(item)
      ? [
          {
            id: "forward-intercept",
            label: "Forward + intercept response",
            icon: "corner-down-right",
            actionId: "checkpoint.forward-intercept-response",
            ...off,
            action: { type: "forward", interceptResponse: true },
          },
        ]
      : []),
    { id: "drop", label: "Drop", icon: "x", actionId: "checkpoint.drop-intercepted", action: { type: "drop" } },
    "sep",
    {
      id: "copy-url",
      label: "Copy URL",
      icon: "copy",
      ...(url ? {} : { disabled: true, hint: "No URL yet" }),
      action: { type: "copy-url" },
    },
    {
      id: "revert",
      label: "Revert edit",
      icon: "undo",
      actionId: "checkpoint.revert-edit",
      ...(dirty ? {} : { disabled: true, hint: "No edits" }),
      action: { type: "revert" },
    },
    ...extensionItems(extensions, "pair", { off: pairOfItem(item) ? null : "Not sent yet" }),
  ];
}
