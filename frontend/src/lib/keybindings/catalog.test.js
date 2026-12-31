import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalog, createCatalog, interfaceActionId, railSlotDefaultBinding } from "./catalog.js";
import { createKeymap } from "./keymap.js";
import { MACOS, WINDOWS_LINUX } from "./platform.js";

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

// Launchpad ids predate the redesign and stay put so saved profiles keep
// their overrides (docs/adr/2026-10-10-keybinding-profiles-override-factory-defaults.md); only the menu text follows the new page.
test("Launchpad actions say Launchpad, not Tab or Settings", () => {
  const catalog = buildCatalog();
  for (const action of catalog.inContext("launchpad")) {
    assert.doesNotMatch(`${action.label} | ${action.description} | ${action.keywords}`, /\btab\b|settings/i, action.id);
  }
});

// Marasi's defaults always use ⌘ (Ctrl), so every one works in the open
// Marasi menu, where a key without it types into the search, and the menu
// shows it as the action's key. Every built-in action has a default binding
// unless explicitly marked `optionalDefault` (reachable via ⌘K and rebindable).
test("every factory default uses ⌘ on macOS and Ctrl on Windows and Linux", () => {
  const catalog = buildCatalog();
  for (const action of catalog.actions) {
    const hasMac = action.defaults[MACOS].length > 0;
    const hasWin = action.defaults[WINDOWS_LINUX].length > 0;
    assert.equal(hasMac, hasWin, `${action.id} matches defaults across platforms`);
    assert.ok(hasMac || action.optionalDefault, `${action.id} has no default`);
    for (const binding of action.defaults[MACOS]) assert.match(binding, /^meta\+/, `${action.id}: ${binding}`);
    for (const binding of action.defaults[WINDOWS_LINUX]) assert.match(binding, /^ctrl\+/, `${action.id}: ${binding}`);
  }
});

// Checkpoint ids predate the redesigned page (a settings accordion) and
// the Items | Rules contexts, and stay put so saved profiles keep their
// overrides; only the menu text and the context follow the page.
test("Checkpoint actions name the Items | Rules page, not accordion or settings", () => {
  const catalog = buildCatalog();
  for (const action of catalog.inContext("checkpoint")) {
    assert.doesNotMatch(`${action.label} | ${action.description} | ${action.keywords}`, /accordi|settings/i, action.id);
  }
});

// Menu groups: the Marasi menu gathers related menu actions under a menu
// group, opened in the menu by ⌥ (Alt) + its menu letter.

test("the global menu groups gather Marasi's own actions as the spec lists them", () => {
  const catalog = buildCatalog();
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
    "go-armory", "go-logbook", "go-extensions", "go-workshop", "go-cyberchef", "go-excalidraw", "go-interact", "go-settings",
  ]);
  assert.deepEqual(inGroup("project").sort(), ["check-for-updates", "connections", "export-project", "new-project", "open-project", "open-service-log", "setup-listener", "toggle-listener"]);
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
    ["view", "View", "V", ["copy-browser-view-url", "group-entries-length", "group-entries-none", "group-entries-url", "open-messages", "toggle-group-by-host", "toggle-group-by-status", "toggle-prettify", "toggle-render", "toggle-settings", "toggle-sidebar", "toggle-word-wrap", "view-metadata", "view-notes"]],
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
});

test("Logbook, Compass, the Armory drawer and the WebSocket contexts have no menu groups", () => {
  const catalog = buildCatalog();
  for (const context of ["logbook", "compass", "armory.drawer", "websocket", "websocket.stream", "websocket.checkpoint", "websocket.inject"]) {
    assert.deepEqual(catalog.groupsIn(context), [], context);
    assert.ok(catalog.inContext(context).every((a) => !a.group), context);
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

test("buildCatalog marks the 11 reorderable built-in Go to actions as positionalDefault while keeping Home, Settings, Connections and Reset Text Size fixed", () => {
  const catalog = buildCatalog();
  const positionalIds = [
    "global.go-ledger",
    "global.go-compass",
    "global.go-checkpoint",
    "global.go-launchpad",
    "global.go-armory",
    "global.go-logbook",
    "global.go-extensions",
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

test("buildCatalog assigns positional 2-8 and alt+shift+1..4 defaults from railOrder on both platforms", () => {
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
    "extensions", // slot 11 -> ⌘⌥⇧3 / Ctrl+Alt+Shift+3
    "workshop",   // slot 12 -> ⌘⌥⇧4 / Ctrl+Alt+Shift+4
  ];
  const catalog = buildCatalog({ railOrder: customOrder });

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
    ["global.go-extensions", ["meta+alt+shift+3"], ["ctrl+alt+shift+3"]],
    ["global.go-workshop", ["meta+alt+shift+4"], ["ctrl+alt+shift+4"]],
    ["global.go-settings", ["meta+,"], ["ctrl+,"]],
    ["global.connections", ["meta+9"], ["ctrl+9"]],
    ["global.reset-text-size", ["meta+0"], ["ctrl+0"]],
  ];
  for (const [id, mac, win] of expected) {
    assert.deepEqual(catalog.get(id).defaults, { [MACOS]: mac, [WINDOWS_LINUX]: win }, id);
  }

  // Go to group emits Home, then the 11 built-in pages in rail order, then Settings.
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
    "global.go-extensions",
    "global.go-workshop",
    "global.go-settings",
  ]);
});

test("railSlotDefaultBinding formats primary 2-8 and overflow alt+shift+1..9 bindings per platform", () => {
  assert.equal(railSlotDefaultBinding({ id: "ledger" }, 0, MACOS), "meta+2");
  assert.equal(railSlotDefaultBinding({ id: "ledger" }, 0, WINDOWS_LINUX), "ctrl+2");
  assert.equal(railSlotDefaultBinding({ id: "cyberchef" }, 6, MACOS), "meta+8");
  assert.equal(railSlotDefaultBinding({ id: "excalidraw" }, 7, MACOS), "meta+alt+shift+1");
  assert.equal(railSlotDefaultBinding({ id: "interact" }, 8, WINDOWS_LINUX), "ctrl+alt+shift+2");
  assert.equal(railSlotDefaultBinding({ id: "extra" }, 9, MACOS), "meta+alt+shift+3");
  assert.equal(railSlotDefaultBinding({ id: "extra" }, 16, MACOS), null);
});

test("an interface's action keeps its id across projects, for any package ID, and yields its key to a profile's", () => {
  const ids = ["tfkr/my-ext", "tfkr/my.ext", "tfkr/my_ext", "tfkr/my--ext", "tfkr-/x"].map(interfaceActionId);
  assert.equal(ids[0], "global.open-extension.tfkr.my-ext");
  assert.equal(new Set(ids).size, ids.length);
  const interfaces = ["tfkr/my.ext", "tfkr/b"].map((packageId) => ({ packageId, name: packageId, label: "L" }));
  const keymap = createKeymap(buildCatalog({ interfaces }), MACOS, { "global.go-home": ["meta+alt+1"] });
  assert.deepEqual(interfaces.map(({ packageId }) => keymap.bindingsFor(interfaceActionId(packageId))), [[], ["meta+alt+2"]]);
});
