// Menu contexts: Marasi-defined pages and interface states that decide which
// menu actions are eligible. Each context has a tier; when several eligible
// contexts bind the same key, the most specific tier wins.
import { canOpenDrawerMessages } from "../messages/open.js";
import { kindContexts, MESSAGE_KINDS, MESSAGES_MODAL, stepTab } from "../messages/kinds.js";

export const TIERS = ["overlay", "drawer", "page", "global"];

// A page (and its drawers) is eligible on its route while no modal covers
// it. Only the WebSocket modal lets menu actions through the gate; under it,
// its own overlay contexts and the global context are eligible, never the
// page or drawer beneath.
const onRoute = (route) => (state) => state.route === route && !state.modal;
// The Ledger's drawer is part of the page, held by the Ledger store; the
// layout reports it as `state.ledgerDrawer` ({ open, meta }).
const ledgerDrawerOpen = (state) => Boolean(state.ledgerDrawer?.open);
// Armory's drawer is part of its page too; the layout reports it as
// `state.armoryDrawer` ({ open }).
const armoryDrawerOpen = (state) => Boolean(state.armoryDrawer?.open);

// The Messages modal (lib/messages/kinds.js), and its WebSocket kind's tabs
// in tab order. The modal publishes the open one as `state.websocketTab`.
export const WEBSOCKET_MODAL = MESSAGES_MODAL;
export const WEBSOCKET_TABS = MESSAGE_KINDS.websocket.tabs.map((tab) => tab.id);
// The WebSocket tab `step` places after `tab`, wrapping around.
export function stepWebSocketTab(tab, step) {
  return stepTab(MESSAGE_KINDS.websocket, tab, step);
}

// `page` and `state` name the context for people (the keybinding settings
// sidebar shows the page with the state beneath it); `label` is the short
// form.
//
// `isEligible(state)` receives the dispatcher state (see dispatcher.js). It is
// app-defined; profiles never change it.
//
// A drawer that replaces its page's menu is expressed by eligibility: the
// page context is ineligible while the drawer is open, so its actions never
// run there, whatever the tier order. Drawers that only add a panel
// (Checkpoint and Compass logs) leave their page
// context eligible.
export const CONTEXTS = [
  {
    id: "global",
    tier: "global",
    label: "Global",
    page: "Global",
    state: "Every page",
    isEligible: () => true,
  },
  // The Messages modal: per kind, a context shared by every tab and one per
  // tab (kindContexts). Pages and drawers beneath it are not eligible (see
  // onRoute).
  ...kindContexts(MESSAGE_KINDS.websocket),
  ...kindContexts(MESSAGE_KINDS.stream),
  {
    id: "ledger.drawer-closed",
    tier: "page",
    label: "Ledger",
    page: "Ledger",
    state: "Drawer closed",
    isEligible: (state) => onRoute("/ledger")(state) && !ledgerDrawerOpen(state),
  },
  // Listed before ledger.drawer-open: both are drawer-tier and eligible
  // together on a WebSocket upgrade request, and table order breaks the tie.
  {
    id: "ledger.drawer-open.websocket",
    tier: "drawer",
    label: "Ledger drawer (WebSocket upgrade or streamed pair)",
    page: "Ledger",
    state: "Drawer open (messages)",
    overlaps: ["ledger.drawer-open"],
    isEligible: (state) =>
      onRoute("/ledger")(state) &&
      ledgerDrawerOpen(state) &&
      canOpenDrawerMessages(state.ledgerDrawer.meta),
  },
  {
    id: "ledger.drawer-open",
    tier: "drawer",
    label: "Ledger drawer",
    page: "Ledger",
    state: "Drawer open",
    isEligible: (state) => onRoute("/ledger")(state) && ledgerDrawerOpen(state),
  },
  {
    id: "armory.page",
    tier: "page",
    label: "Armory",
    page: "Armory",
    state: "Drawer closed",
    isEligible: (state) =>
      onRoute("/armory")(state) && !armoryDrawerOpen(state),
  },
  {
    id: "armory.drawer",
    tier: "drawer",
    label: "Armory request drawer",
    page: "Armory",
    state: "Request drawer open",
    isEligible: (state) =>
      onRoute("/armory")(state) && armoryDrawerOpen(state),
  },
  ...[
    ["launchpad", "Launchpad"],
    ["checkpoint", "Checkpoint"],
    ["logbook", "Logbook"],
    ["compass", "Compass"],
    ["workshop", "Workshop"],
    ["cyberchef", "CyberChef"],
    ["excalidraw", "Excalidraw"],
  ].map(([id, label]) => ({
    id,
    tier: "page",
    label,
    page: label,
    state: "Page",
    isEligible: onRoute(`/${id}`),
  })),
  // The Checkpoint workspace's Items | Rules switch; the page reports the
  // open view as `state.checkpointView`. Each view takes the keys that run
  // and edit what it shows (⌘↩, ⌘E), as Compass does, and the page context
  // keeps the dock's actions beside either.
  ...[
    ["item", "Items", "Items view"],
    ["rules", "Rules", "Rules view"],
  ].map(([view, label, state]) => ({
    id: `checkpoint.${view}`,
    tier: "page",
    label: `Checkpoint ${label.toLowerCase()}`,
    page: "Checkpoint",
    state,
    overlaps: ["checkpoint"],
    isEligible: (s) => onRoute("/checkpoint")(s) && (s.checkpointView ?? "item") === view,
  })),
  // The Launchpad tree while it has focus; the layout reports that as
  // `state.launchpadTreeFocused`. The page stays eligible beside it.
  {
    id: "launchpad.tree",
    tier: "page",
    label: "Launchpad tree",
    page: "Launchpad",
    state: "Tree focused",
    overlaps: ["launchpad"],
    isEligible: (state) => onRoute("/launchpad")(state) && Boolean(state.launchpadTreeFocused),
  },
];

function decodedRoute(route) {
  try {
    return decodeURIComponent(route ?? "");
  } catch {
    return route;
  }
}

// An extension's page, `/extension/<name>`. Built per loaded extension (see
// buildCatalog), so it is not in CONTEXTS.
export function extensionPageContext(id, extensionName) {
  return {
    id,
    tier: "page",
    label: extensionName,
    page: extensionName,
    state: "Extension page",
    isEligible: (state) =>
      !state.modal && decodedRoute(state.route) === `/extension/${extensionName}`,
  };
}

// Collision domains for validation. `overlaps` (optional, on either side)
// names same-tier contexts that can be eligible at the same time: precedence
// cannot pick between them, so a binding shared with one is a duplicate, like
// one shared within a context. Contexts that are mutually exclusive, or that
// overlap in a different tier (shadowing), stay separate. Mirrored by
// keybindingCatalog.conflicting in keybinding_validation.go.
export function contextsConflict(contexts, a, b) {
  if (a === b) return true;
  const byId = (id) => contexts.find((context) => context.id === id);
  return Boolean(byId(a)?.overlaps?.includes(b) || byId(b)?.overlaps?.includes(a));
}

export function tierRank(tier) {
  const rank = TIERS.indexOf(tier);
  if (rank === -1) throw new Error(`unknown menu context tier: ${tier}`);
  return rank;
}

// Ids of the contexts eligible in `state`, most specific first. Ties within a
// tier keep table order.
export function eligibleContextIds(state, contexts = CONTEXTS) {
  return contexts
    .filter((context) => context.isEligible(state))
    .map((context, index) => ({ context, index }))
    .sort(
      (a, b) =>
        tierRank(a.context.tier) - tierRank(b.context.tier) ||
        a.index - b.index,
    )
    .map(({ context }) => context.id);
}
