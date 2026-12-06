// Keys a CodeMirror editor leaves to the app. basicSetup binds Mod-Enter to
// insertBlankLine, but ⌘↩ (Ctrl+Enter) is the app's primary execute/send
// shortcut (Launch, Forward, Inject, Update code) and ⌘⇧↩ is Forward +
// Intercept Response: pressed in a focused editor, both would run and insert
// a blank line into the request or script before sending it. These bindings
// claim the keys first and do nothing, so only the app's action runs: a key
// pressed in an editor still bubbles to the app's shortcut listener after
// the editor (keybindings/app.js).
import { Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";

const leaveToApp = () => true;

export const appKeys = Prec.highest(
  keymap.of([
    { key: "Mod-Enter", run: leaveToApp },
    { key: "Mod-Shift-Enter", run: leaveToApp },
  ]),
);
