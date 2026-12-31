// The Launchpad tree's context menu for an Entry selection, as data in the
// shape of the Ledger's row menu (ledger/rowMenu.js), so RowMenu.svelte
// renders it and menuAction runs its shortcuts. Every item is a Move, to the
// end of another launchpad or to a new place in this one, a removal,
// copying the entries' URLs or one entry's browser view URL, Add to Drawing or Send to
// CyberChef with one entry, a Finding or Test case item, or Rename…. A streamed or
// WebSocket entry also opens its messages. Plain functions, so they load under node.
//
// Actions:
//   { type: "move", targetId, name }   to the end of another launchpad
//   { type: "reorder", before }        within the launchpad; before null is the end
//   { type: "rename", id }             prompt for the entry's name
//   { type: "remove" }                 unlink from the launchpad
//   { type: "messages", id }           the entry's Messages modal
//   { type: "copy-url" }               copy the entries' URLs
//   { type: "browser-view", id }       copy the entry's browser view URL
//   { type: "add-to-drawing", id, target }  the entry's pair as a card on
//                                      drawing `target` (an id, or "new")
//   { type: "send-to-chef", id, target }    the entry's request into recipe
//                                      `target` (an id, or "new")
//   { type: "new-finding" }            a new finding with the entries' pairs
//   { type: "new-test-case" }          a new test case with the entries' pairs
//   { type: "link-finding", id, title }      also unlink-finding,
//   { type: "link-test-case", id, title }    unlink-test-case
//   { type: "extension", extension, action }  run on the entries' pairs
import { unlessLaunching } from "../launchPending.js";
import { UNTITLED_LAUNCHPAD } from "./format.js";
import { entryGroupRefusal, moveRefusal } from "./entryMove.js";
import { browserViewRefusal } from "../browserView.js";
import { recordItems } from "../ledger/rowMenu.js";
import { extensionItems } from "../extensions/actionItems.js";
import { canOpenRowMessages } from "../messages/open.js";
import { chefTargetItem, drawingTargetItem } from "../tools/documentTargets.js";

const entriesLabel = (n) => (n === 1 ? "" : ` ${n.toLocaleString()}`);

// Where each Order item puts the picked block, as the `before` a Move takes
// (null for the end), or undefined when the block is already there. The
// block keeps its order; up and down hop it over the nearest unpicked entry.
function reorderBefore(order, picked) {
  const rest = order.filter((id) => !picked.has(id));
  const first = order.findIndex((id) => picked.has(id));
  const last = order.findLastIndex((id) => picked.has(id));
  const atTop = order.slice(0, picked.size).every((id) => picked.has(id));
  const atBottom = order.slice(-picked.size).every((id) => picked.has(id));
  const above = order.slice(0, first).filter((id) => !picked.has(id)).at(-1);
  const below = order.slice(last + 1).find((id) => !picked.has(id));
  return {
    top: atTop ? undefined : rest[0],
    up: above,
    down: below ? rest[rest.indexOf(below) + 1] ?? null : undefined,
    bottom: atBottom ? undefined : null,
  };
}

const ORDER_ITEMS = [
  ["top", "Move to top", "Already first"],
  ["up", "Move up", "Already first"],
  ["down", "Move down", "Already last"],
  ["bottom", "Move to bottom", "Already last"],
];

/**
 * The menu for the Entry selection `ids` in launchpad `launchpadId`, whose
 * `entries` are in entry order. `launchpads` is the launchpad list,
 * `entriesByLaunchpad` the entry lists loaded so far, `pendingIds` the
 * entries whose launch is pending, and `findings` and `testCases` the
 * project's records for the Finding and Test case items. Reordering is off
 * while `groupEntries` is not `"none"` or while `searching`; moving to another
 * launchpad's end is not. `chef` is whether the app offers CyberChef
 * (chefShown); without it, Send to CyberChef is left out. `drawings` and
 * `recipes` are the tool document collections' { items, openId }, which
 * Add to Drawing and Send to CyberChef list. `extensions` are the extension
 * actions on offer (extensionActionsStore).
 */
export function entryMenuFor({
  launchpadId,
  entries = [],
  ids = [],
  launchpads = [],
  entriesByLaunchpad = {},
  pendingIds = [],
  findings = [],
  testCases = [],
  groupEntries = "none",
  searching = false,
  chef = true,
  drawings = null,
  recipes = null,
  extensions = [],
}) {
  const order = entries.map((entry) => entry.ID);
  const picked = order.filter((id) => ids.includes(id));
  const n = picked.length;
  const launching = picked.filter((id) => pendingIds.includes(id)).length;
  const targets = launchpads
    .filter((launchpad) => launchpad.ID !== launchpadId)
    .map((launchpad) => {
      const name = launchpad.Name || UNTITLED_LAUNCHPAD;
      const refused = moveRefusal({
        sourceId: launchpadId,
        ids: picked,
        target: { launchpadId: launchpad.ID, via: "launchpad" },
        targetName: name,
        targetIds: entriesByLaunchpad[launchpad.ID]?.map((entry) => entry.ID) ?? null,
        pendingIds,
      });
      return {
        id: `mv-${launchpad.ID}`,
        label: name,
        count: launchpad.EntryCount ?? 0,
        ...(refused ? { disabled: true, hint: refused } : {}),
        action: { type: "move", targetId: launchpad.ID, name },
      };
    });
  // A pending entry refuses every target alike, so the submenu is shut.
  const moveOff = !targets.length ? "No other launchpads" : launching ? targets[0].hint : null;
  const reorderOff = entryGroupRefusal(groupEntries) ?? (searching ? "Searching" : null);
  const before = reorderBefore(order, new Set(picked));
  const one = n === 1 ? entries.find((entry) => entry.ID === picked[0]) : null;
  const viewOff = one ? browserViewRefusal(one) : "One entry at a time";
  return [
    ...(one && canOpenRowMessages(one)
      ? [{ id: "messages", label: "Open messages", icon: "radio", actionId: "launchpad.open-messages", action: { type: "messages", id: one.ID } }, "sep"]
      : []),
    {
      id: "move",
      label: `Move${entriesLabel(n)} to launchpad`,
      icon: "move",
      ...(moveOff ? { disabled: true, hint: moveOff } : {}),
      sub: [{ heading: "Adds at the end" }, ...targets],
    },
    { heading: "Order" },
    ...ORDER_ITEMS.map(([key, label, already]) => ({
      id: key,
      label,
      icon: key,
      actionId: `launchpad.tree.move-entries-${key}`,
      ...(reorderOff || before[key] === undefined ? { disabled: true, hint: reorderOff ?? already } : {}),
      action: { type: "reorder", before: before[key] ?? null },
    })),
    "sep",
    {
      id: "copy-url",
      label: n === 1 ? "Copy URL" : `Copy${entriesLabel(n)} URLs`,
      icon: "copy",
      action: { type: "copy-url" },
    },
    {
      id: "browser-view",
      label: "Copy browser view URL",
      icon: "globe",
      ...(viewOff ? { disabled: true, hint: viewOff } : {}),
      action: { type: "browser-view", id: picked[0] },
    },
    drawingTargetItem({
      documents: drawings,
      off: one ? null : "One entry at a time",
      action: { type: "add-to-drawing", id: picked[0] },
    }),
    ...(chef
      ? [
          chefTargetItem({
            documents: recipes,
            off: one ? null : "One entry at a time",
            action: { type: "send-to-chef", id: picked[0] },
          }),
        ]
      : []),
    "sep",
    ...recordItems(
      entries.filter((entry) => picked.includes(entry.ID)),
      {
        findings,
        testCases,
        newActionIds: { finding: "launchpad.tree.create-finding", testCase: "launchpad.tree.create-test-case" },
      },
    ),
    ...extensionItems(extensions, "pair", { count: n }),
    "sep",
    {
      id: "rename",
      label: "Rename…",
      icon: "pen",
      ...(one ? {} : { disabled: true, hint: "One entry at a time" }),
      action: { type: "rename", id: picked[0] },
    },
    {
      id: "remove",
      label: `Remove${entriesLabel(n)} from launchpad`,
      icon: "unlink",
      danger: true,
      // Marasi keeps a pending launch's pair in its launchpad (marasi docs/adr/2026-10-18-a-pending-launchs-pair-stays-in-its-launchpad.md).
      ...unlessLaunching(launching),
      action: { type: "remove" },
    },
  ];
}
