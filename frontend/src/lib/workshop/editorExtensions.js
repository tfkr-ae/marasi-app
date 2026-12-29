// Shared CodeMirror 6 extension builder for Workshop Bench and Rig editors.
// Kept in a pure JS module so `node --test` verifies `EditorState.create(...)`
// across every language, VM scope, theme mode, and readonly flag.
import { basicSetup } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import { workshopAutocomplete } from "../autocomplete/autocomplete.js";
import { COMPACT_EDITOR_THEME, luaLanguage } from "../editorLua.js";
import { editorTheme } from "../editorTheme.js";

const FILL_THEME = EditorView.theme({
  "&": { height: "100%" },
  ".cm-scroller": { overflow: "auto", overscrollBehavior: "contain" },
});

/** Maps a Workshop editor language key to its CodeMirror language extension. */
export function workshopLanguageExtension(lang) {
  switch (lang) {
    case "lua":
      return luaLanguage;
    case "json":
      return json();
    case "html":
      return html();
    case "css":
      return css();
    case "js":
      return javascript();
    case "xml":
      return xml();
    default:
      return [];
  }
}

/** Creates the reconfigurable CodeMirror compartments for a Workshop editor. */
export function createWorkshopCompartments() {
  return {
    theme: new Compartment(),
    lang: new Compartment(),
    ac: new Compartment(),
    wrap: new Compartment(),
    vim: new Compartment(),
    ro: new Compartment(),
  };
}

/** Computes the active compartment values for a Workshop editor configuration. */
export function workshopCompartmentValues({
  light = false,
  lang = "lua",
  acKind = "lua",
  vm = "all",
  wrap = true,
  vimExtension = [],
  readonly = false,
} = {}) {
  return {
    // `editorTheme(light)` already includes `autocompleteTheme(light)`.
    theme: editorTheme(light),
    lang: workshopLanguageExtension(lang),
    ac: !readonly && acKind ? workshopAutocomplete({ kind: acKind, vm }) : [],
    wrap: wrap ? EditorView.lineWrapping : [],
    vim: vimExtension,
    ro: [EditorView.editable.of(!readonly), EditorState.readOnly.of(readonly)],
  };
}

/** Builds a CodeMirror `EditorState` for Workshop Bench or Rigs. */
export function buildWorkshopEditorState({
  doc = "",
  compartments = createWorkshopCompartments(),
  values = workshopCompartmentValues(),
  onChange = null,
} = {}) {
  const extensions = [
    indentUnit.of("  "),
    basicSetup,
    keymap.of([indentWithTab]),
    COMPACT_EDITOR_THEME,
    FILL_THEME,
    compartments.theme.of(values.theme),
    compartments.lang.of(values.lang),
    compartments.ac.of(values.ac),
    compartments.wrap.of(values.wrap),
    compartments.vim.of(values.vim),
    compartments.ro.of(values.ro),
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
