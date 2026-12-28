// Shared singleton CodeMirror extensions & theme configs so components never
// recreate StreamLanguage, autocompletion, or EditorView.theme StyleModules
// on mount or re-render. Passing a cached EditorView.theme extension instead
// of svelte-codemirror-editor's `styles` prop avoids injecting a brand-new
// <style> element into document.head (and invalidating styles across the whole
// document) on every route visit.
import { EditorView } from "@codemirror/view";
import { StreamLanguage } from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { autocompletion } from "@codemirror/autocomplete";
import { checkpointCompletionSource, extensionCompletionSource } from "./autocomplete/autocomplete.js";

export const luaLanguage = StreamLanguage.define(lua);
export const luaCompletion = autocompletion({
	override: [extensionCompletionSource],
});
/** For Checkpoint's rules, which can use only part of the Lua API. */
export const checkpointLuaCompletion = autocompletion({
	override: [checkpointCompletionSource],
});
export const COMPACT_EDITOR_THEME = EditorView.theme({
	"&": { fontSize: "0.6875rem" },
});
export const DRAWER_EDITOR_THEME = EditorView.theme({
	"&": { height: "100%", fontSize: "0.6875rem" },
	// Scrolling stops at the editor's edges: no bounce past them and no
	// scroll passed on to the page.
	".cm-scroller": { overflow: "auto", overscrollBehavior: "contain" },
	// The pane around the editor keeps the first line off the drawer's
	// top line.
	".cm-content": { paddingTop: "0" },
});
