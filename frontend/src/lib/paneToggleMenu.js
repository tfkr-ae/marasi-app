// The Prettify and wrap menu actions of a page whose panes follow the shared
// toggles (paneToggles.js). They act on the side with the focus, or on both.
import { Sparkles, WrapText } from "lucide-svelte";
import { paneWrap, prettify } from "../stores";
import { focusedSide } from "./focusedSide.js";

/**
 * The two menu entries of `context`, a catalog context with both actions. A
 * page whose panes don't all follow the toggles gives its own handlers, and
 * `prettifyOffered`, whether Prettify would do anything now: without it the
 * menu leaves the entry out.
 */
export const paneToggleMenu = (
	context,
	{ onPrettify = () => prettify.toggle(focusedSide()), onWrap = () => paneWrap.toggle(focusedSide()), prettifyOffered = undefined } = {},
) => [
	{ actionId: `${context}.toggle-prettify`, icon: Sparkles, handler: onPrettify, offered: prettifyOffered },
	{ actionId: `${context}.toggle-word-wrap`, icon: WrapText, handler: onWrap },
];
