import { eligibleContextIds } from "./contexts.js";
import { isEditable, isInEditor, shortcutGate, stateGate } from "./gate.js";
import { bindingFromEvent } from "./keys.js";
import { createKeymap, OPEN_MENU } from "./keymap.js";
import { liveKeybindings } from "./profiles.js";

// The central shortcut dispatcher. It owns the keymap (catalog + current
// platform + overrides) and a live handler registry keyed by action id. For
// each key event it resolves exactly one winning action:
//   1. the gate decides whether menu actions may run at all (gate.js);
//   2. the event becomes one canonical binding (keys.js);
//   3. among actions bound to it, only those in contexts eligible for the
//      current state are candidates, and the most specific tier wins
//      (overlay > drawer > page > global, see contexts.js).
// The winner's most recently registered handler runs; registration order
// never chooses between different actions.
//
// `keybindings` is the saved state from GetKeybindings ({ config, problem });
// the active profile's variant for the current platform is live, or the
// factory bindings when it is unusable (`problem` in the snapshot says why).
// `overrides` (keyed by platform variant: { macos: {id: [...]}, ... }) sets
// raw overrides directly and is used when no `keybindings` are given.
export function createDispatcher({ catalog, platform, overrides = {}, keybindings = null }) {
  let keymap;
  let problem = "";
  let letters = {};
  const handlers = new Map();
  const subscribers = new Set();

  function snapshot() {
    return {
      catalog: keymap.catalog,
      platform: keymap.platform,
      bindingsFor: keymap.bindingsFor,
      // The live profile's menu letter overrides, by group id (menuModel.js).
      letters,
      problem,
    };
  }

  function configure(next = {}) {
    catalog = next.catalog ?? catalog;
    platform = next.platform ?? platform;
    overrides = next.overrides ?? overrides;
    keybindings = next.keybindings ?? keybindings;
    const live = keybindings
      ? liveKeybindings(keybindings, catalog, platform)
      : { overrides: overrides[platform] ?? {}, problem: "" };
    problem = live.problem;
    letters = live.letters ?? {};
    keymap = createKeymap(catalog, platform, live.overrides, { knownActions: live.knownActions });
    const current = snapshot();
    for (const fn of subscribers) fn(current);
  }

  function resolve(event, state) {
    const gate = shortcutGate(event, state);
    if (gate === "blocked") return null;
    const binding = bindingFromEvent(event);
    if (!binding) return null;
    // Actions that yield to editors leave their keys to a focused field,
    // and actions disabled on the current route (such as Send to CyberChef
    // on /cyberchef) stay out of the way of that route's own shortcuts.
    const editing = isEditable(event.target);
    const bound = keymap.actionsFor(binding).filter((id) => {
      const action = keymap.catalog.get(id);
      return !(editing && action.yieldsToEditors) && !action.disabledOnRoutes?.includes(state.route);
    });
    return winnerOf(bound, eligibleContextIds(state, keymap.catalog.contexts));
  }

  // The action of `bound` in the first of `contextIds` that has one.
  function winnerOf(bound, contextIds) {
    for (const contextId of contextIds) {
      const winner = bound.find((id) => keymap.catalog.get(id).context === contextId);
      if (winner) return winner;
    }
    return null;
  }

  function handlerFor(actionId) {
    return handlers.get(actionId)?.at(-1);
  }

  function run(actionId) {
    const handler = handlerFor(actionId);
    if (!handler) return false;
    handler();
    return true;
  }

  // Runs the winning action for a keydown event. Returns true and consumes
  // the event when an action ran.
  //
  // Editor-owned keys: a key pressed in a CodeMirror editor goes to the
  // editor first, then to the menu action. ⌘[ / ⌘] indent the line and still
  // switch the Launchpad tab. The window capture listener therefore skips
  // editor events, and a window bubble listener passes `afterEditor: true`
  // to dispatch only those.
  //
  // With the Marasi menu open, a shortcut works as it does with the menu
  // closed: `closeMenu` closes the menu first, then the action runs. The menu
  // shortcut itself toggles the menu, so it is left to its handler. A key no
  // action takes reaches the menu (its group and menu letters).
  function dispatch(event, state, { afterEditor = false, closeMenu } = {}) {
    if (isInEditor(event.target) !== afterEditor) return false;
    const actionId = resolve(event, state);
    if (!actionId || !handlerFor(actionId)) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (actionId !== OPEN_MENU && shortcutGate(event, state) === "menu-open") closeMenu?.();
    return run(actionId);
  }

  // Runs the winning action for `binding`, pressed where the app gets no
  // keydown (interfaceShortcuts.js), among the actions of `contexts` only. The
  // sender keeps a focused field's keys. Returns whether an action ran.
  function press(binding, state, { contexts, closeMenu } = {}) {
    const gate = stateGate(state);
    if (gate === "blocked") return false;
    const bound = keymap.actionsFor(binding).filter((id) => !keymap.catalog.get(id).disabledOnRoutes?.includes(state.route));
    const actionId = winnerOf(bound, eligibleContextIds(state, keymap.catalog.contexts).filter((id) => contexts.includes(id)));
    if (!actionId || !handlerFor(actionId)) return false;
    if (actionId !== OPEN_MENU && gate === "menu-open") closeMenu?.();
    return run(actionId);
  }

  // Whether a keydown would run an action: it resolves to one with a live
  // handler. An editor that takes keys for itself (Vim) asks this first, so
  // it leaves the app's shortcuts to the app (editorVimApp.js).
  function claims(event, state) {
    const actionId = resolve(event, state);
    return Boolean(actionId && handlerFor(actionId));
  }

  // Whether a keydown closes the open modal that `actionId` opened: the
  // event is one of that action's current bindings (looked up by id, so it
  // works wherever the modal was opened from), and no eligible menu action
  // with a live handler claims the event. A menu context the modal itself
  // provides is more specific than the action that opened it: when the
  // opener's key is also bound in the modal's open tab, the key runs that
  // tab's action and the modal stays open.
  function isModalToggle(event, actionId, state) {
    const binding = bindingFromEvent(event);
    if (!binding || !keymap.bindingsFor(actionId).includes(binding)) return false;
    const claimed = resolve(event, state);
    return !(claimed && handlerFor(claimed));
  }

  // Registers the live handler for an action. Returns a function that
  // removes exactly this registration.
  function register(actionId, handler) {
    if (!handlers.has(actionId)) handlers.set(actionId, []);
    handlers.get(actionId).push(handler);
    return () => {
      const stack = handlers.get(actionId);
      const index = stack?.lastIndexOf(handler) ?? -1;
      if (index !== -1) stack.splice(index, 1);
    };
  }

  // Svelte store contract: called now and after every configure().
  function subscribe(fn) {
    subscribers.add(fn);
    fn(snapshot());
    return () => subscribers.delete(fn);
  }

  configure();

  return {
    configure,
    resolve,
    claims,
    dispatch,
    press,
    isModalToggle,
    run,
    register,
    subscribe,
    bindingsFor: (actionId) => keymap.bindingsFor(actionId),
    get catalog() {
      return keymap.catalog;
    },
    get platform() {
      return keymap.platform;
    },
  };
}
