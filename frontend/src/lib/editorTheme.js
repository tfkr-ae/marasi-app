// The code editors' theme for the app's mode ($modeCurrent: true in light
// mode): githubLight or oneDark, with the find panel in the app's look
// (editorSearch.js) and, on a phone or tablet, a button that opens it and
// touch sizes (editorFindButton.js). Pass it as a CodeMirror editor's
// `theme`. Each theme is built on first use, when the platform is known,
// and kept, so an editor gets the same value until the mode changes.
import { oneDark } from "@codemirror/theme-one-dark";
import { githubLight } from "@uiw/codemirror-theme-github";
import { showsFindButton, touchFind } from "./editorFindButton.js";
import { searchPanelTheme } from "./editorSearch.js";

const themes = new Map();

export function editorTheme(light) {
  const mobile = showsFindButton();
  const key = `${light ? "light" : "dark"}:${mobile}`;
  if (!themes.has(key)) {
    themes.set(key, [light ? githubLight : oneDark, searchPanelTheme(light), touchFind(light, mobile)]);
  }
  return themes.get(key);
}
