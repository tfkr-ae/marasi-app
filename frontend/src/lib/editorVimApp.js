// Vim for the app's editors: vimLeavingKeys with the app's dispatcher.
import { appClaimsKey } from "./keybindings/app.js";
import { vimLeavingKeys } from "./editorVim.js";

/** Vim that leaves every key a live app action takes to the app. */
export const editorVim = () => vimLeavingKeys(appClaimsKey);
