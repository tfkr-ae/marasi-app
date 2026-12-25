// Test helpers shared by the keybinding tests. Not imported by the app.
import { createCatalog } from "./catalog.js";
import { MACOS, WINDOWS_LINUX } from "./platform.js";
import { validateProfile } from "./profiles.js";

// Every problem in every profile and both platform variants.
export function validateKeybindings(catalog, config) {
  return (config?.profiles ?? []).flatMap((profile) => validateProfile(catalog, profile));
}

export function keydown(key, code, mods = {}, target = { tagName: "BODY" }) {
  return {
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    target,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopImmediatePropagation() {
      this.propagationStopped = true;
    },
    ...mods,
  };
}

export function both(mac, other) {
  return { [MACOS]: [mac], [WINDOWS_LINUX]: [other] };
}

export const contexts = [
  { id: "global", tier: "global", label: "Global", page: "Global", state: "Every page", isEligible: () => true },
  { id: "ledger.drawer-open", tier: "drawer", label: "Ledger drawer", page: "Ledger", state: "Drawer open", isEligible: () => false },
];

export const actions = [
  { id: "global.open-menu", context: "global", label: "Open Marasi Menu", defaults: both("meta+k", "ctrl+k") },
  { id: "global.go-home", context: "global", label: "Marasi", defaults: both("meta+1", "ctrl+1") },
  { id: "global.go-ledger", context: "global", label: "Ledger", defaults: both("meta+2", "ctrl+2") },
  { id: "ledger.drawer-open.close", context: "ledger.drawer-open", label: "Close", defaults: both("meta+e", "ctrl+e") },
];

export const catalog = createCatalog(actions, { contexts });
export const allIds = actions.map((a) => a.id).sort();

export function profile(id, name, overrides = {}, knownActions = allIds) {
  return { id, name, overrides: { [MACOS]: [], [WINDOWS_LINUX]: [], ...overrides }, knownActions };
}

// Menu letters, against fixture groups so the tests hold whatever groups the
// factory catalog has: four global groups.
export function makeLetterCatalog(groupActions, groupContexts) {
  return createCatalog(groupActions, {
    contexts: groupContexts,
    groups: [
      ["go", "Go to", "G"],
      ["project", "Project", "P"],
      ["browser", "Browser & proxy", "B"],
      ["appearance", "Appearance", "A"],
    ].map(([id, label, letter]) => ({ context: "global", id, label, letter, icon: "Eye", tone: "sky", description: label })),
  });
}
