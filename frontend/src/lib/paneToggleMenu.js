// The Prettify and wrap menu actions of a page whose panes follow the shared
// toggles (paneToggles.js). They act on the side with the focus, or on both.
import { Sparkles, WrapText } from "lucide-svelte";
import { paneWrap, prettify } from "../stores";
import { focusedSide } from "./focusedSide.js";

/** The two menu entries of `context`, a catalog context with both actions. */
export const paneToggleMenu = (context) => [
	{ actionId: `${context}.toggle-prettify`, icon: Sparkles, handler: () => prettify.toggle(focusedSide()) },
	{ actionId: `${context}.toggle-word-wrap`, icon: WrapText, handler: () => paneWrap.toggle(focusedSide()) },
];
