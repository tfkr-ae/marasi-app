// Vim for a CodeMirror editor, leaving the app's shortcuts to the app.
// codemirror-vim handles every keydown in the editor and stops the event when
// it takes the key: ⌘E reaches it as <M-e> and Ctrl+E as <C-e> (scroll), so
// the app's listener, which runs after the editor (keybindings/app.js), never
// sees it and Edit Intercepted Item, Edit Workshop and the like do nothing.
// This handler runs before Vim's: a key that runs an app action is marked
// handled (CodeMirror prevents its default) and keeps bubbling to the app.
import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { vim } from "@replit/codemirror-vim";
import { appClaimsKey } from "./keybindings/app.js";

/** Vim that leaves every key a live app action takes to the app. */
export const editorVim = () => [
  Prec.highest(EditorView.domEventHandlers({ keydown: (event) => appClaimsKey(event) })),
  vim(),
];
