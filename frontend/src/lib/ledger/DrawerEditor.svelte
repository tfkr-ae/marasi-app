<script>
	// One of the Ledger drawer's CodeMirror editors: the app's light and dark
	// themes and Vim setting, text-2xs size like the table's rows and the drawer's chrome, filling its
	// pane and scrolling inside it. Long strings fold (longStrings.js); a
	// `suspend` event says whether a shown one stopped the lines wrapping.
	import { createEventDispatcher } from "svelte";
	import CodeMirror from "svelte-codemirror-editor";
	import { editorTheme } from "../editorTheme.js";
	import { DRAWER_EDITOR_THEME } from "../editorLua.js";
	import { editorVim } from "../editorVimApp.js";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { marasiConfig } from "../../stores";
	import { hiddenHeadersState } from "../../stores/hiddenHeadersStore.js";
	import { httpHighlighting } from "../httpHighlight.js";
	import { hiddenHeaders } from "../hiddenHeaders.js";
	import { clearSelectionOnBlur } from "./leaveEditor.js";
	import { longStrings } from "../longStrings.js";
	import { shortParses } from "../shortParses.js";
	import { findMemory } from "../editorFindMemory.js";
	import { matchedHighlight } from "./matchedHighlight.js";

	/** The text: a string, or for a large read-only one a CodeMirror document (editorText.js). */
	export let value = "";
	/** A CodeMirror language, or "http" for a request or response. */
	export let lang = undefined;
	/** Syntax highlighting setting for "http" editors ("auto" | "enabled" | "disabled" | undefined). */
	export let syntaxMode = undefined;
	/** Whether "auto" colours the body, when that isn't for `value`'s own length to say (`isShortBody`). */
	export let shortBody = undefined;
	/** The Wrap lines toggle. */
	export let wrap = false;
	export let readonly = true;
	export let placeholder = undefined;
	/** The magnifier in the editor's corner on a phone or tablet; off where a header has a find icon. */
	export let findButton = true;
	/** The key its find panel remembers its query under, per page and pane (editorFindMemory.js). */
	export let findKey = undefined;
	/** The Ledger query's terms to mark (laneTerms in matchedIn.js), and the lane's colour. */
	export let matchTerms = null;
	export let matchColor = undefined;

	const dispatch = createEventDispatcher();
	// Svelte takes an object prop as changed on every update, even the same
	// one, and the editor loads whatever it is given anew, losing its scroll
	// and selection. So only another value goes on to it.
	let loaded = value;
	$: if (value !== loaded) loaded = value;
	const onChange = (event) => (value = loaded = event.detail);
	const onSuspend = (suspended) => dispatch("suspend", suspended);
	const onMatches = (count) => dispatch("matches", count);
	$: httpExtensions = lang === "http" ? httpHighlighting({ mode: syntaxMode, shortBody }) : [];
	$: hiddenHeaderExtensions =
		lang === "http"
			? hiddenHeaders({
					enabled: $hiddenHeadersState.enabled,
					matcher: $hiddenHeadersState.matcher,
					editable: !readonly,
				})
			: [];
	$: vimExtensions = $marasiConfig.VimEnabled ? editorVim() : [];
	$: findExtensions = findMemory(findKey);
	$: matchExtensions = matchedHighlight({ terms: matchTerms, color: matchColor, onCount: onMatches });
	$: wrapExtension = longStrings({ wrap, mode: $marasiConfig.WrapMode, onSuspend });
	// Memoize the extensions array so changing `value` alone never passes a new
	// array identity to svelte-codemirror-editor (which otherwise triggers an
	// extra StateEffect.reconfigure + full re-parse on every pair switch).
	$: extensions = [
		DRAWER_EDITOR_THEME,
		...httpExtensions,
		shortParses,
		...hiddenHeaderExtensions,
		...vimExtensions,
		clearSelectionOnBlur,
		...findExtensions,
		...matchExtensions,
		wrapExtension,
	];
	$: theme = editorTheme($modeCurrent, { findButton });
</script>

<!-- An editable one reports every change at once (nodebounce), so a change
     is never lost to the editor's own debounce when it closes. -->
<CodeMirror
	class="ledger-editor h-full min-h-0"
	value={loaded}
	lang={lang === "http" ? undefined : lang}
	{theme}
	{extensions}
	{readonly}
	{placeholder}
	nodebounce={!readonly}
	on:change={onChange}
	on:change
/>
