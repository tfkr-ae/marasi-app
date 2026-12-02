// The code editors' theme for the app's mode ($modeCurrent: true in light
// mode): githubLight or oneDark, with the find panel in the app's look
// (editorSearch.js). Pass it as a CodeMirror editor's `theme`.
import { oneDark } from "@codemirror/theme-one-dark";
import { githubLight } from "@uiw/codemirror-theme-github";
import { searchPanelTheme } from "./editorSearch.js";

const themes = {
  light: [githubLight, searchPanelTheme(true)],
  dark: [oneDark, searchPanelTheme(false)],
};

export const editorTheme = (light) => (light ? themes.light : themes.dark);
