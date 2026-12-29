// Whether a key event may run menu actions at all, before any binding is
// looked up. Returns:
// - "blocked": no menu action runs.
// - "menu-open": the Marasi menu is open. Every eligible action may run, as
//   with the menu closed: the menu shortcut closes it, and any other
//   shortcut closes it and runs its action (dispatch's closeMenu). Typing
//   stays in its search field (unmodified keys belong to the field).
// - "open": every eligible action may run.
//
// `state` is the dispatcher state: { route, modal, dialogOpen, ... }.
//
// Typing suppression: a binding without meta, ctrl or alt (Shift alone does
// not count) never runs while focus is in an editable target, on any route.
// Modified shortcuts keep the per-route form-field rules below, and editors
// such as CodeMirror keep the keys they handle themselves (Vim mode).
import { MESSAGES_MODAL } from "../messages/kinds.js";
import { bindingFromEvent, isModifiedBinding } from "./keys.js";

// Routes where modified shortcuts also fire from inside form fields, such as
// the Marasi menu from the Launchpad search, rename and create fields, or
// ⌘U from a Settings field, ⌘K from CyberChef's operation search, or ⌘T
// from Compass's Filter rules… field.
// Actions that yield to editors still leave their keys to the field.
const FORM_FIELD_ROUTES = new Set(["/ledger", "/logbook", "/launchpad", "/settings", "/cyberchef", "/compass", "/workshop"]);
const FORM_FIELD_TAGS = new Set(["INPUT", "SELECT", "TEXTAREA"]);
// The Marasi menu's own search field.
const MENU_SEARCH_ID = "commandmenu";

function blockedByFormField(event, state) {
  if (FORM_FIELD_ROUTES.has(state.route)) return false;
  const target = event.target;
  if (!target || !FORM_FIELD_TAGS.has(target.tagName)) return false;
  return target.id !== MENU_SEARCH_ID;
}

// Whether the target is inside a CodeMirror editor: its contenteditable
// content or the editor's wrapper elements.
export function isInEditor(target) {
  return Boolean(target?.closest?.(".cm-editor"));
}

// Inputs, textareas, selects, contenteditable hosts and editor surfaces.
export function isEditable(target) {
  if (!target) return false;
  if (FORM_FIELD_TAGS.has(target.tagName) || target.isContentEditable) return true;
  return isInEditor(target);
}

// Escape-to-close/cancel, Tab/Shift+Tab focus traversal and dialog or query
// Enter (with or without Shift) belong to the page, never to a menu action.
// Profile validation, import and shortcut capture refuse them as bindings.
const INTERACTION_KEYS = new Set(["escape", "tab", "enter"]);

export function isReservedBinding(binding) {
  if (!binding || isModifiedBinding(binding)) return false;
  return INTERACTION_KEYS.has(binding.replace(/^shift\+/, ""));
}

// Why a reserved binding cannot be bound, naming its keys as printed on the
// keyboard: "Shift+Tab is reserved for dialogs and focus".
export function reservedBindingProblem(binding) {
  const keys = binding.split("+").map((key) => key.charAt(0).toUpperCase() + key.slice(1));
  return `${keys.join("+")} is reserved for dialogs and focus`;
}

// Unmodified keys are left to the page: always for interaction keys, and for
// every key while the researcher is typing.
function unmodifiedKeyBelongsToPage(event) {
  const binding = bindingFromEvent(event);
  if (!binding || isModifiedBinding(binding)) return false;
  return isReservedBinding(binding) || isEditable(event.target);
}

// Embedded tools that keep some modified keys while focus is inside them,
// over any Marasi binding: Excalidraw's canvas keeps duplicate (⌘D), zoom
// (⌘=, ⌘-, ⌘0) and group (⌘G, ⌘⇧G). Every other key, ⌘K included, still
// reaches Marasi. A runtime rule only: profiles may still bind these keys,
// which then work everywhere else.
const KEPT_BY_EMBEDS = [
  {
    selector: ".excalidraw",
    keys: ["d", "=", "-", "0", "g", "shift+g"].flatMap((key) => [`meta+${key}`, `ctrl+${key}`]),
  },
];

function keptByEmbed(event) {
  const binding = bindingFromEvent(event);
  if (!binding) return false;
  return KEPT_BY_EMBEDS.some(
    ({ selector, keys }) => keys.includes(binding) && Boolean(event.target?.closest?.(selector)),
  );
}

// What the app's state says, whatever the key and wherever it was pressed.
export function stateGate(state) {
  // The keybindings settings modal is recording a shortcut.
  if (state.capturing) return "blocked";
  // The Messages modal is an overlay menu context whose own menu actions run
  // through the dispatcher while it is open.
  if (state.modal && state.modal !== MESSAGES_MODAL) return "blocked";
  // An open <dialog> without a modal is the Marasi menu itself.
  if (!state.modal && state.dialogOpen) return "menu-open";
  return "open";
}

export function shortcutGate(event, state) {
  const gate = stateGate(state);
  if (gate === "blocked") return "blocked";
  if (blockedByFormField(event, state)) return "blocked";
  if (unmodifiedKeyBelongsToPage(event)) return "blocked";
  if (keptByEmbed(event)) return "blocked";
  return gate;
}
