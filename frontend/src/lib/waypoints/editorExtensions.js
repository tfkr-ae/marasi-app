// Shared CodeMirror 6 extension builder for Settings → Waypoints.
// Kept in a pure JS module so `node --test` verifies `EditorState.create(...)`,
// inline line-error decorations, theme modes, and Mod-s save keybinding.
import { basicSetup } from "codemirror";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { Decoration, EditorView, keymap, placeholder } from "@codemirror/view";
import { editorTheme } from "../editorTheme.js";
import { appKeys } from "../editorKeys.js";
import { hostsLanguage } from "./hosts.js";

// Module singletons so CodeMirror never injects duplicate <style> elements on re-render.
const WAYPOINT_EDITOR_THEME = EditorView.theme({
  "&": { height: "100%", fontSize: "0.75rem" },
  ".cm-scroller": { overflow: "auto", overscrollBehavior: "contain" },
  ".cm-content": { padding: "0.375rem 0" },
});

const WAYPOINT_ERROR_THEME = EditorView.baseTheme({
  ".cm-waypoint-error-line": {
    backgroundColor: "rgb(var(--color-error-500) / 0.14)",
  },
});

const WAYPOINT_PLACEHOLDER = placeholder(
  "# Redirect target hosts like /etc/hosts\n# 10.0.0.5 app.internal api.internal\n# 127.0.0.1:8443 app.internal:443",
);

/** Creates the reconfigurable CodeMirror compartments for the Waypoints editor. */
export function createWaypointsCompartments() {
  return {
    theme: new Compartment(),
    vim: new Compartment(),
    errors: new Compartment(),
  };
}

/**
 * Computes inline line-highlight decorations for 1-based error line numbers.
 * Out-of-range lines are safely skipped as the user edits.
 */
export function errorLineDecorations(errorLines = []) {
  const unique = [...new Set(errorLines.filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  if (unique.length === 0) return [];
  return EditorView.decorations.compute(["doc"], (state) => {
    const ranges = [];
    for (const lineNum of unique) {
      if (lineNum > state.doc.lines) continue;
      const line = state.doc.line(lineNum);
      ranges.push(Decoration.line({ class: "cm-waypoint-error-line" }).range(line.from));
    }
    return Decoration.set(ranges, true);
  });
}

/** Computes active compartment values for the Waypoints editor. */
export function waypointsCompartmentValues({
  light = false,
  vimExtension = [],
  errorLines = [],
} = {}) {
  return {
    theme: editorTheme(light),
    vim: vimExtension,
    errors: errorLineDecorations(errorLines),
  };
}

function isModS(event) {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    typeof event.key === "string" &&
    event.key.toLowerCase() === "s"
  );
}

/** Builds a CodeMirror `EditorState` for Settings → Waypoints. */
export function buildWaypointsEditorState({
  doc = "",
  compartments = createWaypointsCompartments(),
  values = waypointsCompartmentValues(),
  onChange = null,
  onSave = null,
} = {}) {
  const extensions = [
    basicSetup,
    hostsLanguage,
    WAYPOINT_EDITOR_THEME,
    WAYPOINT_ERROR_THEME,
    WAYPOINT_PLACEHOLDER,
    EditorView.contentAttributes.of({
      "aria-label": "Waypoints hosts editor",
      "aria-multiline": "true",
    }),
    appKeys,
    Prec.highest(
      EditorView.domEventHandlers({
        keydown: (event) => {
          if (!isModS(event)) return false;
          event.preventDefault();
          onSave?.();
          return true;
        },
      }),
    ),
    Prec.highest(
      keymap.of([
        {
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            onSave?.();
            return true;
          },
        },
      ]),
    ),
    compartments.theme.of(values.theme),
    compartments.vim.of(values.vim),
    compartments.errors.of(values.errors),
  ];
  if (onChange) {
    extensions.push(
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        onChange(update.state.doc.toString());
      }),
    );
  }
  return EditorState.create({ doc, extensions });
}
