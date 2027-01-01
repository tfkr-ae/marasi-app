// Entry point for `virtual:interface-editor` (frontend/interfaceScripts.js).
// Injected immediately before `sdk/main.js` ONLY for rigs declaring
// `clients["marasi-app"].editor: true`. `sdk/parts/editor.js` consumes and
// deletes `__marasiEditorFactory` before any rig code runs.
import { createEditorFactory } from "./editorRuntime.js";

Object.defineProperty(window, "__marasiEditorFactory", {
  value: createEditorFactory(window),
  configurable: true,
  enumerable: false,
  writable: false,
});
