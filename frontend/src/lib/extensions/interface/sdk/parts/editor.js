// Wires the opt-in CodeMirror 6 editor and diff primitives onto `marasi.ui`.
// When `clients["marasi-app"].editor` is not true, the editor bundle is never
// injected (zero overhead) and calling these methods throws a clear error.

function notEnabled(name) {
  return Object.assign(
    new Error(`marasi.ui.${name} requires "editor": true under clients["marasi-app"] in manifest.json`),
    { code: "editor_not_enabled" },
  );
}

export function editor(_link, win) {
  const factory = win.__marasiEditorFactory ?? null;
  if ("__marasiEditorFactory" in win) {
    try {
      delete win.__marasiEditorFactory;
    } catch {
      // Ignore if a test froze window.
    }
  }
  return {
    ui: {
      /** Creates a CodeMirror 6 editor with HTTP/code highlighting, theme sync, and find. Requires `"editor": true` in manifest.json. */
      create_editor(container, config) {
        if (!factory) throw notEnabled("create_editor");
        return factory.create_editor(container, config);
      },
      /** Creates a side-by-side or unified diff viewer. Requires `"editor": true` in manifest.json. */
      create_diff(container, config) {
        if (!factory) throw notEnabled("create_diff");
        return factory.create_diff(container, config);
      },
    },
  };
}
