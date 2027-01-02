// Wires the opt-in CodeMirror 6 editor, worker-backed diff, and dual-rail pair
// view primitives onto `marasi.ui`. When `clients["marasi-app"].editor` is not
// true, the editor bundle is never injected (zero overhead) and calling these
// methods throws a clear error.

function notEnabled(name) {
  return Object.assign(
    new Error(`marasi.ui.${name} requires "editor": true under clients["marasi-app"] in manifest.json`),
    { code: "editor_not_enabled" },
  );
}

export function editor(link, win, { internal } = {}) {
  const factory = win.__marasiEditorFactory ?? null;
  if ("__marasiEditorFactory" in win) {
    try {
      delete win.__marasiEditorFactory;
    } catch {
      // Ignore if a test froze window.
    }
  }
  if (factory?.editorSelectionHeld && internal) {
    internal.hasEditorSelection = factory.editorSelectionHeld;
  }

  const bridge = {
    prettify: (text, options) => link.request("ui.prettify", text, options),
    copy: (text) => link.request("ui.copy", text),
    diff: (left, right) => link.request("ui.diff", left, right),
    getPair: (id) => link.request("traffic.get", id),
    theme: () => win.marasi?.ui?.theme,
    onTheme: (cb) => win.marasi?.ui?.on_theme?.(cb),
    onBack: (cb) => win.marasi?.ui?.on_back?.(cb),
  };

  return {
    ui: {
      /** Creates a CodeMirror 6 editor with optional native 24px header bar, long-string folding, and Prettify LRU. Requires `"editor": true` in manifest.json. */
      create_editor(container, config) {
        if (!factory) throw notEnabled("create_editor");
        return factory.create_editor(container, config, bridge);
      },
      /** Creates a worker-backed side-by-side or unified diff viewer. Requires `"editor": true` in manifest.json. */
      create_diff(container, config) {
        if (!factory) throw notEnabled("create_diff");
        return factory.create_diff(container, config, bridge);
      },
      /** Creates a Ledger-style dual-rail HTTP pair inspector with command strip, collapsible rails, and unified mobile swipe stage. Requires `"editor": true` in manifest.json. */
      create_pair_view(container, config) {
        if (!factory) throw notEnabled("create_pair_view");
        return factory.create_pair_view(container, config, bridge);
      },
    },
  };
}
