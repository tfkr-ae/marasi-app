// The code editors' theme for the app's mode ($modeCurrent: true in light
// mode): githubLight or oneDark, with the find panel in the app's look
// (editorSearch.js), compact gutters and, on a phone or tablet, a button
// that opens the find panel and touch sizes (editorFindButton.js). Pass it as
// a CodeMirror editor's `theme`. Each theme is built on first use, when the
// platform is known, and kept, so an editor gets the same value until the
// mode changes. `findButton: false` leaves out the magnifier, for an editor
// whose header has its own find icon.
import { EditorView } from "@codemirror/view";
import { oneDark } from "@codemirror/theme-one-dark";
import { githubLight } from "@uiw/codemirror-theme-github";
import { autocompleteTheme } from "./autocomplete/theme.js";
import { showsFindButton, touchFind } from "./editorFindButton.js";
import { searchPanelTheme } from "./editorSearch.js";

// CodeMirror's base theme pads each line number 5px left and 3px right and
// keeps the column at least 20px wide, and pads each fold marker 1px a side.
// The line numbers keep 4px on the left and 2px on the right and are always
// at least two digits wide, so the column doesn't widen at line 10 while you
// type; the fold markers lose their padding, so the text starts closer to
// the edge.
export const compactGutters = EditorView.theme({
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 2px 0 4px", minWidth: "calc(2ch + 6px)" },
  ".cm-foldGutter span": { padding: "0" },
});

const themes = new Map();

export function editorTheme(light, { findButton = true } = {}) {
  const mobile = showsFindButton();
  const key = `${light ? "light" : "dark"}:${mobile}:${findButton}`;
  if (!themes.has(key)) {
    themes.set(key, [
      light ? githubLight : oneDark,
      searchPanelTheme(light),
      autocompleteTheme(light),
      compactGutters,
      touchFind(light, mobile, findButton),
    ]);
  }
  return themes.get(key);
}
