import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalog, createCatalog, extensionsWithGUI, railSlotDefaultBinding } from "./catalog.js";
import { contextsConflict } from "./contexts.js";
import { createKeymap } from "./keymap.js";
import { MACOS, WINDOWS_LINUX } from "./platform.js";
import { factoryProfile, validateProfile } from "./profiles.js";

test("menu opening is a global action bound to ⌘K on macOS and Ctrl+K on Windows/Linux", () => {
  const action = buildCatalog().get("global.open-menu");
  assert.equal(action.context, "global");
  assert.deepEqual(action.defaults, { [MACOS]: ["meta+k"], [WINDOWS_LINUX]: ["ctrl+k"] });
});

test("global navigation and utility actions use the standardized defaults", () => {
  const catalog = buildCatalog();
  const expected = [
    ["global.go-home", "Marasi", "meta+1", "ctrl+1"],
    ["global.go-ledger", "Ledger", "meta+2", "ctrl+2"],
    ["global.go-compass", "Compass", "meta+3", "ctrl+3"],
    ["global.go-checkpoint", "Checkpoint", "meta+4", "ctrl+4"],
    ["global.go-launchpad", "Launchpad", "meta+5", "ctrl+5"],
    ["global.go-armory", "Armory", "meta+6", "ctrl+6"],
    ["global.go-logbook", "Logbook", "meta+7", "ctrl+7"],
    ["global.go-workshop", "Workshop", "meta+8", "ctrl+8"],
    ["global.go-cyberchef", "CyberChef", "meta+alt+shift+1", "ctrl+alt+shift+1"],
    ["global.go-excalidraw", "Excalidraw", "meta+alt+shift+2", "ctrl+alt+shift+2"],
    ["global.go-interact", "Interactsh", "meta+alt+shift+3", "ctrl+alt+shift+3"],
    ["global.go-settings", "Settings", "meta+,", "ctrl+,"],
    ["global.start-chrome", "Start Chrome", "meta+alt+b", "ctrl+alt+b"],
    ["global.download-certificate", "Download Certificate", "meta+alt+k", "ctrl+alt+k"],
    ["global.copy-certificate", "Copy Certificate", "meta+alt+shift+k", "ctrl+alt+shift+k"],
    ["global.jump-to-toast", "Jump to Toast", "meta+.", "ctrl+."],
    ["global.open-project", "Open Project", "meta+alt+o", "ctrl+alt+o"],
    ["global.new-project", "New Project", "meta+alt+n", "ctrl+alt+n"],
    ["global.setup-listener", "Setup Listener", "meta+alt+shift+p", "ctrl+alt+shift+p"],
    ["global.toggle-listener", "Toggle Listener", "meta+alt+p", "ctrl+alt+p"],
    ["global.toggle-vim", "Toggle Vim Mode", "meta+alt+v", "ctrl+alt+v"],
    ["global.toggle-light-mode", "Toggle Light Mode", "meta+alt+shift+t", "ctrl+alt+shift+t"],
    ["global.toggle-hidden-headers", "Toggle Hidden Headers", "meta+shift+h", "ctrl+shift+h"],
    ["global.toggle-intercept", "Toggle Intercept", "meta+shift+i", "ctrl+shift+i"],
  ];
  for (const [id, label, mac, win] of expected) {
    const action = catalog.get(id);
    assert.ok(action, id);
    assert.equal(action.label, label, id);
    assert.equal(action.context, "global", id);
    assert.deepEqual(action.defaults, { [MACOS]: [mac], [WINDOWS_LINUX]: [win] }, id);
  }
});

test("the palette order of global actions is preserved", () => {
  const ids = buildCatalog().inContext("global").map((a) => a.id);
  assert.deepEqual(ids.slice(0, 4), ["global.open-menu", "global.go-home", "global.go-ledger", "global.go-compass"]);
  assert.equal(ids.at(-1), "global.toggle-intercept");
});

test("Open Service log is a global Project action bound to ⌘⌥L and Ctrl+Alt+L", () => {
  const action = buildCatalog().get("global.open-service-log");
  assert.ok(action);
  assert.equal(action.label, "Open Service log");
  assert.equal(action.context, "global");
  assert.equal(action.group, "project");
  assert.deepEqual(action.defaults, { [MACOS]: ["meta+alt+l"], [WINDOWS_LINUX]: ["ctrl+alt+l"] });
});

test("Check for updates… is a global Marasi menu action bound to ⌘⌥U and Ctrl+Alt+U", () => {
  const action = buildCatalog().get("global.check-for-updates");
  assert.ok(action);
  assert.equal(action.label, "Check for updates…");
  assert.equal(action.context, "global");
  assert.deepEqual(action.defaults, { [MACOS]: ["meta+alt+u"], [WINDOWS_LINUX]: ["ctrl+alt+u"] });
});

test("Connections… is a global Marasi menu action bound to ⌘9 and Ctrl+9", () => {
  const action = buildCatalog().get("global.connections");
  assert.ok(action);
  assert.equal(action.label, "Connections…");
  assert.equal(action.context, "global");
  assert.deepEqual(action.defaults, { [MACOS]: ["meta+9"], [WINDOWS_LINUX]: ["ctrl+9"] });
});

test("an unknown action id has no catalog entry", () => {
  assert.equal(buildCatalog().get("global.does-not-exist"), undefined);
});

test("extension navigation actions are identified by extension name, not position", () => {
  const first = buildCatalog({ extensions: [{ Name: "workshop" }, { Name: "Port Scanner" }] });
  const reordered = buildCatalog({ extensions: [{ Name: "Port Scanner" }, { Name: "workshop" }] });
  assert.ok(first.get("global.open-extension.port-scanner"));
  assert.ok(reordered.get("global.open-extension.port-scanner"));
  assert.equal(first.get("global.open-extension.port-scanner").label, "Port Scanner");
});

test("extension navigation defaults follow today's ⌘⌥1–9 order of the extension list", () => {
  const extensions = Array.from({ length: 10 }, (_, i) => ({ Name: `ext${i}` }));
  const catalog = buildCatalog({
    extensions: [{ Name: "checkpoint" }, ...extensions],
  });
  assert.equal(catalog.get("global.open-extension.checkpoint"), undefined);
  assert.deepEqual(catalog.get("global.open-extension.ext0").defaults, {
    [MACOS]: ["meta+alt+1"],
    [WINDOWS_LINUX]: ["ctrl+alt+1"],
  });
  assert.deepEqual(catalog.get("global.open-extension.ext8").defaults[MACOS], ["meta+alt+9"]);
  assert.deepEqual(catalog.get("global.open-extension.ext9").defaults, { [MACOS]: [], [WINDOWS_LINUX]: [] });
});

const scanner = { Name: "Port Scanner" };
const scannerMenu = [
  { name: "Scan", subtitle: "Scan ports", keywords: "scan", action: "scanPorts", keys: ["⌘+⇧+H", "ctrl+⇧+H"] },
  { name: "Stop", action: "stop_scan", keys: ["⌘+⇧+J", "ctrl+⇧+J"] },
];

test("an extension's declared menu actions are identified by extension and action, not position", () => {
  const catalog = buildCatalog({
    extensions: [{ Name: "workshop" }, scanner],
    extensionMenus: { "Port Scanner": scannerMenu },
  });
  const scan = catalog.get("extension.port-scanner.scanports");
  assert.equal(scan.context, "extension-page.port-scanner");
  assert.equal(scan.label, "Scan");
  assert.equal(scan.description, "Scan ports");
  assert.equal(scan.keywords, "scan");
  assert.deepEqual(scan.defaults, { [MACOS]: ["meta+shift+h"], [WINDOWS_LINUX]: ["ctrl+shift+h"] });

  const reordered = buildCatalog({
    extensions: [scanner, { Name: "workshop" }],
    extensionMenus: { "Port Scanner": [...scannerMenu].reverse() },
  });
  assert.deepEqual(reordered.get("extension.port-scanner.scanports").defaults, scan.defaults);
  assert.deepEqual(reordered.get("extension.port-scanner.stop-scan").defaults[MACOS], ["meta+shift+j"]);
});

test("every extension page has a Toggle Settings action bound to ⌘P", () => {
  const catalog = buildCatalog({ extensions: [scanner] });
  const toggle = catalog.get("extension-page.port-scanner.toggle-settings");
  assert.equal(toggle.context, "extension-page.port-scanner");
  assert.equal(toggle.label, "Toggle Port Scanner Settings");
  assert.deepEqual(toggle.defaults, { [MACOS]: ["meta+p"], [WINDOWS_LINUX]: ["ctrl+p"] });
});

test("extension-declared ids never clash with Marasi's own extension actions", () => {
  const catalog = buildCatalog({
    extensions: [scanner],
    extensionMenus: {
      "Port Scanner": [
        { name: "Open", action: "open", keys: ["⌘+⇧+Y", "ctrl+⇧+Y"] },
        { name: "Settings", action: "toggle-settings", keys: ["⌘+⇧+G", "ctrl+⇧+G"] },
      ],
    },
  });
  assert.ok(catalog.get("global.open-extension.port-scanner"));
  assert.ok(catalog.get("extension-page.port-scanner.toggle-settings"));
  assert.ok(catalog.get("extension.port-scanner.open"));
  assert.ok(catalog.get("extension.port-scanner.toggle-settings"));
});

// ⌥ + a global group's letter opens that group in every menu, extension
// pages included, so an extension can't claim it (and block every save).
test("an extension default on ⌥ + a global group's letter is dropped, and the profile stays valid", () => {
  const catalog = buildCatalog({
    extensions: [scanner],
    extensionMenus: {
      "Port Scanner": [
        { name: "Scan", action: "scan", keys: ["⌥+G", "alt+G"] },
        { name: "Pause", action: "pause", keys: ["⌥+J", "alt+J"] },
      ],
    },
  });
  assert.deepEqual(catalog.get("extension.port-scanner.scan").defaults, { [MACOS]: [], [WINDOWS_LINUX]: [] });
  assert.deepEqual(catalog.get("extension.port-scanner.pause").defaults, { [MACOS]: ["alt+j"], [WINDOWS_LINUX]: ["alt+j"] });
  assert.deepEqual(validateProfile(catalog, factoryProfile()), []);
});

test("malformed extension menu items never break the catalog", () => {
  const catalog = buildCatalog({
    extensions: [scanner],
    extensionMenus: {
      "Port Scanner": [
        { name: "No action", keys: ["⌘+⇧+Q", "ctrl+⇧+Q"] },
        { name: "Bad keys", action: "bad", keys: ["⌘+⇧", "hyper+x"] },
        { name: "Same key both", action: "both", keys: "⌘+⇧+V, ctrl+⇧+V" },
        { name: "Duplicate", action: "Bad", keys: ["⌘+⇧+Z", "ctrl+⇧+Z"] },
        "not an item",
      ],
      Missing: [{ name: "Ghost", action: "ghost" }],
    },
  });
  const ids = catalog.actions.map((a) => a.id).filter((id) => id.startsWith("extension."));
  assert.deepEqual(ids, ["extension.port-scanner.bad", "extension.port-scanner.both"]);
  assert.deepEqual(catalog.get("extension.port-scanner.bad").defaults, { [MACOS]: [], [WINDOWS_LINUX]: [] });
  assert.deepEqual(catalog.get("extension.port-scanner.both").defaults, {
    [MACOS]: ["meta+shift+v", "ctrl+shift+v"],
    [WINDOWS_LINUX]: ["meta+shift+v", "ctrl+shift+v"],
  });
});

test("an action outside the lowercase dot/dash id format is rejected", () => {
  const define = (id) => () =>
    createCatalog([{ id, context: "global", label: "x", defaults: {} }]);
  assert.throws(define("global.Go_Home"));
  assert.throws(define("global.go home"));
});

test("an action in an unknown menu context is rejected", () => {
  assert.throws(() =>
    createCatalog([{ id: "nowhere.thing", context: "nowhere", label: "x", defaults: {} }]),
  );
});

test("the keymap shows only the current platform's bindings", () => {
  const catalog = buildCatalog();
  assert.deepEqual(createKeymap(catalog, MACOS).bindingsFor("global.go-home"), ["meta+1"]);
  assert.deepEqual(createKeymap(catalog, WINDOWS_LINUX).bindingsFor("global.go-home"), ["ctrl+1"]);
  assert.deepEqual(createKeymap(catalog, MACOS).actionsFor("ctrl+1"), []);
});

test("the keymap finds the actions bound to a key", () => {
  const keymap = createKeymap(buildCatalog(), MACOS);
  assert.deepEqual(keymap.actionsFor("meta+,"), ["global.go-settings"]);
});

test("an override replaces an action's defaults and an empty override unbinds it", () => {
  const keymap = createKeymap(buildCatalog(), MACOS, {
    "global.go-home": ["meta+h", "meta+h", "⌘+0"],
    "global.go-ledger": [],
  });
  assert.deepEqual(keymap.bindingsFor("global.go-home"), ["meta+h", "meta+0"]);
  assert.deepEqual(keymap.actionsFor("meta+1"), []);
  assert.deepEqual(keymap.bindingsFor("global.go-ledger"), []);
  assert.deepEqual(keymap.bindingsFor("global.go-compass"), ["meta+3"]);
});

test("only extensions that rendered a GUI get a page: Workshop's core page is not duplicated", () => {
  const extensions = [{ Name: "checkpoint" }, { Name: "workshop" }, { Name: "probe" }, { Name: "quiet" }];
  const ui = {
    workshop: { state: { count: 1 } }, // state only: no GUI
    probe: { state: {}, icon: { type: "icon", name: "Bug" } },
    quiet: { state: {}, main: { type: "text" } },
  };
  assert.deepEqual(extensionsWithGUI(extensions, ui).map((e) => e.Name), ["probe", "quiet"]);

  const catalog = buildCatalog({ extensions: extensionsWithGUI(extensions, ui) });
  assert.equal(catalog.get("global.open-extension.workshop"), undefined);
  assert.equal(catalog.contexts.some((c) => c.id === "extension-page.workshop"), false);
  // Positional defaults count GUI extensions only.
  assert.deepEqual(catalog.get("global.open-extension.probe").defaults[MACOS], ["meta+alt+1"]);
  assert.deepEqual(catalog.get("global.open-extension.quiet").defaults[MACOS], ["meta+alt+2"]);

  const withWorkshopGUI = { ...ui, workshop: { state: {}, icon: { type: "icon", name: "Hammer" } } };
  assert.ok(buildCatalog({ extensions: extensionsWithGUI(extensions, withWorkshopGUI) }).get("global.open-extension.workshop"));
});

// Launchpad ids predate the redesign and stay put so saved profiles keep
// their overrides (docs/adr/2026-10-10-keybinding-profiles-override-factory-defaults.md); only the menu text follows the new page.
test("Launchpad actions keep their ids and say Launchpad, not Tab or Settings", () => {
  const catalog = buildCatalog();
  const expected = [
    ["launchpad.toggle-settings", "Rename Launchpad", "meta+shift+r", "ctrl+shift+r"],
    ["launchpad.next-tab", "Next Launchpad", "meta+]", "ctrl+]"],
    ["launchpad.previous-tab", "Previous Launchpad", "meta+[", "ctrl+["],
    ["launchpad.delete-tab", "Delete Launchpad", "meta+shift+d", "ctrl+shift+d"],
    ["launchpad.next-entry", "Next Entry", "meta+shift+]", "ctrl+shift+]"],
    ["launchpad.launch", "Launch", "meta+enter", "ctrl+enter"],
  ];
  for (const [id, label, mac, win] of expected) {
    const action = catalog.get(id);
    assert.ok(action, id);
    assert.equal(action.label, label, id);
    assert.deepEqual(action.defaults, { [MACOS]: [mac], [WINDOWS_LINUX]: [win] }, id);
  }
  for (const action of catalog.inContext("launchpad")) {
    assert.doesNotMatch(`${action.label} | ${action.description} | ${action.keywords}`, /\btab\b|settings/i, action.id);
  }
});

test("the Launchpad tree moves the entry selection a step with ⌘ arrows and to the ends with ⌘⇧ arrows", () => {
  const catalog = buildCatalog();
  const expected = [
    ["launchpad.tree.move-entries-up", "Move Entries Up", "arrowup"],
    ["launchpad.tree.move-entries-down", "Move Entries Down", "arrowdown"],
    ["launchpad.tree.move-entries-top", "Move Entries to Top", "shift+arrowup"],
    ["launchpad.tree.move-entries-bottom", "Move Entries to Bottom", "shift+arrowdown"],
  ];
  for (const [id, label, binding] of expected) {
    const action = catalog.get(id);
    assert.ok(action, id);
    assert.equal(action.context, "launchpad.tree", id);
    assert.equal(action.label, label, id);
    assert.deepEqual(action.defaults, { [MACOS]: [`meta+${binding}`], [WINDOWS_LINUX]: [`ctrl+${binding}`] }, id);
  }
});

test("Interactsh is a positional Go to action bound to ⌘⌥⇧3 / Ctrl+Alt+Shift+3 by default", () => {
  const action = buildCatalog().get("global.go-interact");
  assert.ok(action);
  assert.equal(action.label, "Interactsh");
  assert.equal(action.context, "global");
  assert.equal(action.group, "go");
  assert.equal(action.positionalDefault, true);
  assert.deepEqual(action.defaults, { [MACOS]: ["meta+alt+shift+3"], [WINDOWS_LINUX]: ["ctrl+alt+shift+3"] });
});

// Marasi's defaults always use ⌘ (Ctrl), so every one works in the open
// Marasi menu, where a key without it types into the search, and the menu
// shows it as the action's key. Extension navigation keeps ⌘⌥1–9. Every
// built-in action has a default binding.
test("every factory default uses ⌘ on macOS and Ctrl on Windows and Linux", () => {
  const catalog = buildCatalog({ extensions: [{ Name: "Port Scanner" }] });
  const unbound = [];
  for (const action of catalog.actions) {
    const hasMac = action.defaults[MACOS].length > 0;
    const hasWin = action.defaults[WINDOWS_LINUX].length > 0;
    assert.equal(hasMac, hasWin, `${action.id} matches defaults across platforms`);
    if (!hasMac) {
      assert.equal(action.positionalDefault, true, `${action.id} has no default and is not positionalDefault`);
      unbound.push(action.id);
    }
    for (const binding of action.defaults[MACOS]) assert.match(binding, /^meta\+/, `${action.id}: ${binding}`);
    for (const binding of action.defaults[WINDOWS_LINUX]) assert.match(binding, /^ctrl\+/, `${action.id}: ${binding}`);
  }
  assert.deepEqual(unbound, []);
});

test("the Launchpad tree starts a finding or test case from the entry selection", () => {
  const catalog = buildCatalog();
  const expected = [
    ["launchpad.tree.create-finding", "New Finding from Entries", "meta+shift+f", "ctrl+shift+f"],
    ["launchpad.tree.create-test-case", "New Test Case from Entries", "meta+shift+t", "ctrl+shift+t"],
  ];
  for (const [id, label, mac, win] of expected) {
    const action = catalog.get(id);
    assert.ok(action, id);
    assert.equal(action.context, "launchpad.tree", id);
    assert.equal(action.label, label, id);
    assert.deepEqual(action.defaults, { [MACOS]: [mac], [WINDOWS_LINUX]: [win] }, id);
  }
});

test("the Launchpad page offers search, create, sidebar, grouping, compare, revert, messages, jump, Advanced, target and Raw actions", () => {
  const catalog = buildCatalog();
  const expected = [
    ["launchpad.focus-search", "Search Launchpads", "meta+s", "ctrl+s"],
    ["launchpad.create", "New Launchpad", "meta+n", "ctrl+n"],
    ["launchpad.toggle-sidebar", "Toggle Launchpad Sidebar", "meta+\\", "ctrl+\\"],
    ["launchpad.toggle-group-by-status", "Group by Status", "meta+shift+g", "ctrl+shift+g"],
    ["launchpad.toggle-compare", "Compare Entries", "meta+shift+c", "ctrl+shift+c"],
    ["launchpad.toggle-compare-view", "Switch Compare Request/Response", "meta+shift+s", "ctrl+shift+s"],
    ["launchpad.swap-compare", "Swap Compared Entries", "meta+shift+x", "ctrl+shift+x"],
    ["launchpad.jump-to-latest", "Jump to Last Entry", "meta+j", "ctrl+j"],
    ["launchpad.cancel-launch", "Cancel Launch", "meta+shift+.", "ctrl+shift+."],
    ["launchpad.revert-draft", "Revert Draft", "meta+shift+u", "ctrl+shift+u"],
    ["launchpad.open-messages", "Open Messages", "meta+shift+o", "ctrl+shift+o"],
    ["launchpad.toggle-advanced", "Toggle Advanced", "meta+shift+a", "ctrl+shift+a"],
    ["launchpad.focus-target", "Edit Target", "meta+l", "ctrl+l"],
    ["launchpad.toggle-raw", "Toggle Raw", "meta+b", "ctrl+b"],
  ];
  for (const [id, label, mac, win] of expected) {
    const action = catalog.get(id);
    assert.ok(action, id);
    assert.equal(action.context, "launchpad", id);
    assert.equal(action.label, label, id);
    assert.deepEqual(action.defaults, { [MACOS]: [mac], [WINDOWS_LINUX]: [win] }, id);
  }
});

// Checkpoint ids predate the redesigned page (a settings accordion) and
// the Items | Rules contexts, and stay put so saved profiles keep their
// overrides; only the menu text and the context follow the page.
test("Checkpoint actions keep their ids and name the Items | Rules page", () => {
  const catalog = buildCatalog();
  const expected = [
    ["checkpoint.toggle-settings", "checkpoint", "Toggle Rules", "meta+p", "ctrl+p"],
    ["checkpoint.toggle-sidebar", "checkpoint", "Toggle Held Sidebar", "meta+\\", "ctrl+\\"],
    ["checkpoint.edit-rules", "checkpoint.rules", "Edit Rules", "meta+e", "ctrl+e"],
    ["checkpoint.update-rules", "checkpoint.rules", "Update Rules", "meta+enter", "ctrl+enter"],
    ["checkpoint.previous-item", "checkpoint", "Previous Held Item", "meta+[", "ctrl+["],
    ["checkpoint.next-item", "checkpoint", "Next Held Item", "meta+]", "ctrl+]"],
    ["checkpoint.edit-intercepted", "checkpoint.item", "Edit Intercepted Item", "meta+e", "ctrl+e"],
    ["checkpoint.forward-intercepted", "checkpoint.item", "Forward Intercepted Item", "meta+enter", "ctrl+enter"],
    ["checkpoint.drop-intercepted", "checkpoint.item", "Drop Intercepted Item", "meta+d", "ctrl+d"],
    ["checkpoint.revert-edit", "checkpoint.item", "Revert Edit", "meta+shift+u", "ctrl+shift+u"],
    ["checkpoint.show-logs", "checkpoint", "Show Logs", "meta+l", "ctrl+l"],
  ];
  for (const [id, context, label, mac, win] of expected) {
    const action = catalog.get(id);
    assert.ok(action, id);
    assert.equal(action.context, context, id);
    assert.equal(action.label, label, id);
    assert.deepEqual(action.defaults, { [MACOS]: [mac], [WINDOWS_LINUX]: [win] }, id);
  }
  for (const action of catalog.inContext("checkpoint")) {
    assert.doesNotMatch(`${action.label} | ${action.description} | ${action.keywords}`, /accordi|settings/i, action.id);
  }
});

// Menu groups: the Marasi menu gathers related menu actions under a menu
// group, opened in the menu by ⌘ (Ctrl) + its menu letter.

test("every menu action's group exists in the action's own context", () => {
  const catalog = buildCatalog({ extensions: [{ Name: "Port Scanner" }], extensionMenus: { "Port Scanner": [{ name: "Scan", action: "scan" }] } });
  for (const action of catalog.actions) {
    if (!action.group) continue;
    assert.ok(catalog.group(action.context, action.group), `${action.id}: no group ${action.group} in ${action.context}`);
  }
});

test("the global menu groups gather Marasi's own actions as the spec lists them", () => {
  const catalog = buildCatalog({ extensions: [{ Name: "Port Scanner" }] });
  const inGroup = (id) =>
    catalog
      .inContext("global")
      .filter((a) => a.group === id)
      .map((a) => a.id.replace(/^global\./, ""));
  assert.deepEqual(
    catalog.groupsIn("global").map((g) => [g.id, g.label, g.letter]),
    [
      ["go", "Go to", "G"],
      ["project", "Project", "P"],
      ["browser", "Browser & proxy", "B"],
      ["appearance", "Appearance", "A"],
    ],
  );
  assert.deepEqual(inGroup("go"), [
    "go-home", "go-ledger", "go-compass", "go-checkpoint", "go-launchpad",
    "go-armory", "go-logbook", "go-workshop", "go-cyberchef", "go-excalidraw", "go-interact", "go-settings", "open-extension.port-scanner",
  ]);
  assert.deepEqual(inGroup("project").sort(), ["check-for-updates", "connections", "new-project", "open-project", "open-service-log", "setup-listener", "toggle-listener"]);
  assert.deepEqual(inGroup("browser").sort(), ["copy-certificate", "download-certificate", "start-chrome", "toggle-intercept"]);
  assert.deepEqual(inGroup("appearance").sort(), [
    "decrease-text-size", "increase-text-size", "reset-text-size", "toggle-hidden-headers", "toggle-light-mode", "toggle-vim",
  ]);
  assert.equal(catalog.get("global.jump-to-toast").group, undefined);
  assert.equal(catalog.get("global.open-menu").group, undefined);
});

// A context's menu groups as [id, label, letter, slugs of its actions].
function groupsOf(catalog, context) {
  return catalog.groupsIn(context).map((g) => [
    g.id,
    g.label,
    g.letter,
    catalog
      .inContext(context)
      .filter((a) => a.group === g.id)
      .map((a) => a.id.slice(a.id.lastIndexOf(".") + 1))
      .sort(),
  ]);
}

test("the Ledger with its drawer open groups its actions as the spec lists them", () => {
  const catalog = buildCatalog();
  assert.deepEqual(groupsOf(catalog, "ledger.drawer-open"), [
    ["navigate", "Navigate", "N", ["first-result", "last-result", "next-request", "open-request", "open-row-menu", "previous-request"]],
    ["focus", "Focus", "F", ["focus-exclusion", "focus-query", "focus-sitemap"]],
    ["send", "Send to", "S", ["send-to-armory", "send-to-launchpad"]],
    ["logbook", "Logbook", "L", ["create-finding", "create-test-case", "link-finding", "link-test-case", "unlink-finding", "unlink-test-case"]],
    ["copy", "Copy", "C", ["copy-browser-view-url", "copy-curl", "copy-raw-request", "copy-raw-response", "copy-url"]],
    ["view", "View", "V", ["columns", "toggle-fullscreen", "toggle-prettify", "toggle-render", "toggle-sidebar", "toggle-word-wrap", "view-metadata", "view-note"]],
  ]);
  assert.equal(catalog.get("ledger.drawer-open.delete").group, undefined);
  assert.equal(catalog.get("ledger.drawer-open.websocket.open-stream").group, undefined);
});

test("Open Messages keeps the WebSocket stream action's id and uses ⌘⇧O", () => {
  const open = buildCatalog().get("ledger.drawer-open.websocket.open-stream");
  assert.equal(open.label, "Open Messages");
  assert.match(open.keywords, /messages/);
  assert.deepEqual(open.defaults, { [MACOS]: ["meta+shift+o"], [WINDOWS_LINUX]: ["ctrl+shift+o"] });
});

test("the Ledger with its drawer closed groups only Focus", () => {
  const catalog = buildCatalog();
  assert.deepEqual(groupsOf(catalog, "ledger.drawer-closed"), [
    ["focus", "Focus", "F", ["focus-exclusion", "focus-query", "focus-sitemap"]],
  ]);
});

test("the Launchpad groups its actions as Launch, Navigate, Compare, View and Entries", () => {
  const catalog = buildCatalog();
  assert.deepEqual(groupsOf(catalog, "launchpad"), [
    ["launch", "Launch", "L", ["cancel-launch", "create", "delete-tab", "edit-request", "focus-target", "launch", "revert-draft", "toggle-advanced", "toggle-raw", "toggle-tls"]],
    ["navigate", "Navigate", "N", ["focus-search", "jump-to-latest", "next-entry", "next-tab", "previous-entry", "previous-tab"]],
    ["compare", "Compare", "C", ["swap-compare", "toggle-compare", "toggle-compare-view"]],
    ["view", "View", "V", ["copy-browser-view-url", "open-messages", "toggle-group-by-status", "toggle-prettify", "toggle-render", "toggle-settings", "toggle-sidebar", "toggle-word-wrap", "view-metadata", "view-notes"]],
  ]);
  assert.deepEqual(groupsOf(catalog, "launchpad.tree"), [
    ["entries", "Entries", "E", catalog.inContext("launchpad.tree").map((a) => a.id.slice("launchpad.tree.".length)).sort()],
  ]);
  assert.equal(catalog.group("launchpad", "navigate").description, "Move between launchpads and entries");
  assert.equal(catalog.group("ledger.drawer-open", "navigate").description, "Move between requests");
});

test("the Armory page groups Templates and Runs, with the rest loose", () => {
  const catalog = buildCatalog();
  assert.deepEqual(groupsOf(catalog, "armory.page"), [
    ["templates", "Templates", "T", ["create-template", "delete-template", "edit-template", "next-template", "previous-template", "save-template", "toggle-prettify", "toggle-word-wrap"]],
    ["runs", "Runs", "R", ["cancel-run", "launch-run", "next-run", "pause-run", "previous-run", "refresh-runs"]],
  ]);
  for (const slug of ["toggle-settings", "toggle-sidebar", "open-first-request", "select-all-traffic"]) {
    assert.equal(catalog.get(`armory.page.${slug}`).group, undefined, slug);
  }
});

test("the Checkpoint groups Held items under I, since H is reserved, and the Items view's Selected item under S", () => {
  const catalog = buildCatalog();
  assert.deepEqual(groupsOf(catalog, "checkpoint"), [
    ["held", "Held items", "I", ["drop-picked", "forward-picked", "next-item", "previous-item", "toggle-stream-intercept"]],
  ]);
  assert.deepEqual(groupsOf(catalog, "checkpoint.item"), [
    ["selected", "Selected item", "S", ["drop-intercepted", "edit-intercepted", "forward-intercept-response", "forward-intercepted", "revert-edit", "toggle-prettify", "toggle-render", "toggle-word-wrap"]],
  ]);
  // The Rules view's two actions stay loose.
  assert.deepEqual(groupsOf(catalog, "checkpoint.rules"), []);
  assert.equal(catalog.get("checkpoint.toggle-settings").group, undefined);
  assert.equal(catalog.get("checkpoint.toggle-sidebar").group, undefined);
  assert.equal(catalog.get("checkpoint.show-logs").group, undefined);
});

test("Logbook, Compass, Workshop, the Armory drawer and the WebSocket contexts have no menu groups", () => {
  const catalog = buildCatalog();
  for (const context of ["logbook", "compass", "workshop", "armory.drawer", "websocket", "websocket.stream", "websocket.checkpoint", "websocket.inject"]) {
    assert.deepEqual(catalog.groupsIn(context), [], context);
    assert.ok(catalog.inContext(context).every((a) => !a.group), context);
  }
});

test("no page menu group uses a global group's letter (G, P, B or A)", () => {
  const catalog = buildCatalog();
  const global = new Map(catalog.groupsIn("global").map((g) => [g.letter, g.id]));
  assert.deepEqual([...global.keys()].sort(), ["A", "B", "G", "P"]);
  for (const group of catalog.groups) {
    if (group.context === "global") continue;
    assert.ok(
      !global.has(group.letter),
      `${group.context}.${group.id} uses ${group.letter}, the letter of global.${global.get(group.letter)}`,
    );
  }
});

// A menu level holds a context's groups, those of the same-tier contexts it
// overlaps (the Launchpad tree's Entries sits beside the Launchpad's), and
// the global groups.
test("menu letters are unique at each menu level, overlapping contexts and global groups included", () => {
  const catalog = buildCatalog();
  const global = catalog.groupsIn("global");
  for (const context of catalog.contexts) {
    const page = catalog.contexts
      .filter((other) => other.id !== "global" && contextsConflict(catalog.contexts, context.id, other.id))
      .flatMap((other) => catalog.groupsIn(other.id));
    const level = context.id === "global" ? global : [...page, ...global];
    const seen = new Map();
    for (const group of level) {
      assert.ok(!seen.has(group.letter), `${context.id}: ${group.id} and ${seen.get(group.letter)} share ${group.letter}`);
      seen.set(group.letter, group.id);
    }
  }
});

test("no menu group uses K, Q or H", () => {
  for (const group of buildCatalog().groups) {
    assert.match(group.letter, /^[A-Z]$/, group.id);
    assert.ok(!["K", "Q", "H"].includes(group.letter), `${group.context}.${group.id} uses ${group.letter}`);
  }
});

test("every menu group has a label, an icon, a tone and a description", () => {
  const groups = buildCatalog().groups;
  assert.ok(groups.length >= 4);
  for (const group of groups) {
    for (const field of ["label", "icon", "tone", "description"]) {
      assert.ok(typeof group[field] === "string" && group[field].length > 0, `${group.context}.${group.id} has no ${field}`);
    }
  }
});

test("buildCatalog marks the 10 reorderable built-in Go to actions as positionalDefault while keeping Home, Settings, Connections and Reset Text Size fixed", () => {
  const catalog = buildCatalog();
  const positionalIds = [
    "global.go-ledger",
    "global.go-compass",
    "global.go-checkpoint",
    "global.go-launchpad",
    "global.go-armory",
    "global.go-logbook",
    "global.go-workshop",
    "global.go-cyberchef",
    "global.go-excalidraw",
    "global.go-interact",
  ];
  for (const id of positionalIds) {
    assert.equal(catalog.get(id).positionalDefault, true, `${id} should be positionalDefault`);
  }
  for (const id of ["global.go-home", "global.go-settings", "global.connections", "global.reset-text-size"]) {
    assert.ok(!catalog.get(id).positionalDefault, `${id} should not be positionalDefault`);
  }
});

test("buildCatalog assigns positional 2-8 and alt+shift+1..3 defaults from railOrder on both platforms", () => {
  const customOrder = [
    "cyberchef",  // slot 2 -> ⌘2 / Ctrl+2
    "interact",   // slot 3 -> ⌘3 / Ctrl+3
    "excalidraw", // slot 4 -> ⌘4 / Ctrl+4
    "launchpad",  // slot 5 -> ⌘5 / Ctrl+5
    "logbook",    // slot 6 -> ⌘6 / Ctrl+6
    "ledger",     // slot 7 -> ⌘7 / Ctrl+7
    "armory",     // slot 8 -> ⌘8 / Ctrl+8
    "checkpoint", // slot 9 -> ⌘⌥⇧1 / Ctrl+Alt+Shift+1
    "compass",    // slot 10 -> ⌘⌥⇧2 / Ctrl+Alt+Shift+2
    "workshop",   // slot 11 -> ⌘⌥⇧3 / Ctrl+Alt+Shift+3
  ];
  const catalog = buildCatalog({ railOrder: customOrder, extensions: [{ Name: "Repeater" }] });

  const expected = [
    ["global.go-home", ["meta+1"], ["ctrl+1"]],
    ["global.go-cyberchef", ["meta+2"], ["ctrl+2"]],
    ["global.go-interact", ["meta+3"], ["ctrl+3"]],
    ["global.go-excalidraw", ["meta+4"], ["ctrl+4"]],
    ["global.go-launchpad", ["meta+5"], ["ctrl+5"]],
    ["global.go-logbook", ["meta+6"], ["ctrl+6"]],
    ["global.go-ledger", ["meta+7"], ["ctrl+7"]],
    ["global.go-armory", ["meta+8"], ["ctrl+8"]],
    ["global.go-checkpoint", ["meta+alt+shift+1"], ["ctrl+alt+shift+1"]],
    ["global.go-compass", ["meta+alt+shift+2"], ["ctrl+alt+shift+2"]],
    ["global.go-workshop", ["meta+alt+shift+3"], ["ctrl+alt+shift+3"]],
    ["global.go-settings", ["meta+,"], ["ctrl+,"]],
    ["global.connections", ["meta+9"], ["ctrl+9"]],
    ["global.reset-text-size", ["meta+0"], ["ctrl+0"]],
  ];
  for (const [id, mac, win] of expected) {
    assert.deepEqual(catalog.get(id).defaults, { [MACOS]: mac, [WINDOWS_LINUX]: win }, id);
  }

  // Go to group emits Home, then the 10 built-in pages in rail order, then Settings, then extensions.
  const goOrder = catalog
    .inContext("global")
    .filter((a) => a.group === "go")
    .map((a) => a.id);
  assert.deepEqual(goOrder, [
    "global.go-home",
    "global.go-cyberchef",
    "global.go-interact",
    "global.go-excalidraw",
    "global.go-launchpad",
    "global.go-logbook",
    "global.go-ledger",
    "global.go-armory",
    "global.go-checkpoint",
    "global.go-compass",
    "global.go-workshop",
    "global.go-settings",
    "global.open-extension.repeater",
  ]);
});

test("overflow rail pages past slot 8 take positional ⌘⌥⇧1–3 / Ctrl+Alt+Shift+1–3", () => {
  const overflowTools = [
    "launchpad",
    "ledger",
    "logbook",
    "armory",
    "checkpoint",
    "compass",
    "workshop",
    "interact",   // slot 9 -> alt+shift+1
    "excalidraw", // slot 10 -> alt+shift+2
    "cyberchef",  // slot 11 -> alt+shift+3
  ];
  const catalog = buildCatalog({ railOrder: overflowTools });
  assert.deepEqual(catalog.get("global.go-interact").defaults, {
    [MACOS]: ["meta+alt+shift+1"],
    [WINDOWS_LINUX]: ["ctrl+alt+shift+1"],
  });
  assert.deepEqual(catalog.get("global.go-excalidraw").defaults, {
    [MACOS]: ["meta+alt+shift+2"],
    [WINDOWS_LINUX]: ["ctrl+alt+shift+2"],
  });
  assert.deepEqual(catalog.get("global.go-cyberchef").defaults, {
    [MACOS]: ["meta+alt+shift+3"],
    [WINDOWS_LINUX]: ["ctrl+alt+shift+3"],
  });
});

test("railSlotDefaultBinding formats primary 2-8 and overflow alt+shift+1..9 bindings per platform", () => {
  assert.equal(railSlotDefaultBinding({ id: "ledger" }, 0, MACOS), "meta+2");
  assert.equal(railSlotDefaultBinding({ id: "ledger" }, 0, WINDOWS_LINUX), "ctrl+2");
  assert.equal(railSlotDefaultBinding({ id: "workshop" }, 6, MACOS), "meta+8");
  assert.equal(railSlotDefaultBinding({ id: "cyberchef" }, 7, MACOS), "meta+alt+shift+1");
  assert.equal(railSlotDefaultBinding({ id: "excalidraw" }, 8, WINDOWS_LINUX), "ctrl+alt+shift+2");
  assert.equal(railSlotDefaultBinding({ id: "interact" }, 9, MACOS), "meta+alt+shift+3");
  assert.equal(railSlotDefaultBinding({ id: "extra" }, 16, MACOS), null);
});
