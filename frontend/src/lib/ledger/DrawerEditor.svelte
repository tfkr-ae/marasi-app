<script>
	// One of the Ledger drawer's CodeMirror editors: the app's light and dark
	// themes and Vim setting, text-2xs size like the table's rows and the drawer's chrome, filling its
	// pane and scrolling inside it. Long strings fold (longStrings.js); a
	// `suspend` event says whether a shown one stopped the lines wrapping.
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { basicSetup } from "codemirror";
	import { EditorState, StateEffect } from "@codemirror/state";
	import { EditorView, drawSelection, highlightSpecialChars, keymap, lineNumbers, placeholder as placeholderExt } from "@codemirror/view";
	import { defaultHighlightStyle, foldGutter, foldKeymap, indentUnit, syntaxHighlighting } from "@codemirror/language";
	import { defaultKeymap, indentWithTab } from "@codemirror/commands";
	import { searchKeymap } from "@codemirror/search";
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
	const onSuspend = (suspended) => dispatch("suspend", suspended);
	const onMatches = (count) => dispatch("matches", count);

	// Minimal read-only base replacing CodeMirror's heavy basicSetup (no history,
	// autocompletion, closeBrackets, indentOnInput, dropCursor, bracketMatching,
	// or active-line highlighting).
	const READONLY_BASE = [
		indentUnit.of("  "),
		EditorState.readOnly.of(true),
		lineNumbers(),
		highlightSpecialChars(),
		foldGutter(),
		drawSelection(),
		syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
		keymap.of([...defaultKeymap, ...searchKeymap, ...foldKeymap]),
	];
	const EDITABLE_BASE = [
		indentUnit.of("  "),
		EditorState.readOnly.of(false),
		basicSetup,
		keymap.of([indentWithTab]),
	];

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
	$: theme = editorTheme($modeCurrent, { findButton });
	$: langExtension = lang && lang !== "http" ? [lang] : [];
	$: placeholderExtension = placeholder ? [placeholderExt(placeholder)] : [];

	$: config = [
		...(readonly ? READONLY_BASE : EDITABLE_BASE),
		...langExtension,
		...placeholderExtension,
		theme,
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

	// Manage EditorView directly (like EditableText.svelte) so changing `value`
	// and `config` in the same tick executes ONE view.setState instead of
	// setState followed immediately by StateEffect.reconfigure.
	let element;
	let view = null;
	let loaded = value;
	let configured = [];

	function configDeps() {
		return [
			readonly,
			langExtension[0],
			placeholder,
			theme,
			httpExtensions,
			hiddenHeaderExtensions,
			vimExtensions,
			findExtensions,
			matchExtensions,
			wrapExtension,
		];
	}

	function createState(doc, exts) {
		return EditorState.create({ doc: doc ?? "", extensions: exts });
	}

	function follow() {
		const nextDeps = configDeps();
		const sameConfig = nextDeps.length === configured.length && nextDeps.every((d, i) => d === configured[i]);
		configured = nextDeps;
		if (value !== loaded) {
			loaded = value;
			view.setState(createState(loaded, config));
		} else if (!sameConfig) {
			view.dispatch({ effects: StateEffect.reconfigure.of(config) });
		}
	}

	$: if (view) {
		// Reference reactive inputs so Svelte runs follow() on any change.
		value;
		config;
		follow();
	}

	onMount(() => {
		loaded = value;
		configured = configDeps();
		view = new EditorView({
			parent: element,
			state: createState(loaded, config),
			dispatch(transaction) {
				view.update([transaction]);
				if (!readonly && transaction.docChanged) {
					const next = view.state.doc.toString();
					if (next !== loaded) {
						loaded = value = next;
						dispatch("change", next);
					}
				}
			},
		});
	});

	onDestroy(() => view?.destroy());
</script>

<div class="codemirror-wrapper ledger-editor h-full min-h-0" bind:this={element}></div>

<style>
	.codemirror-wrapper :global(.cm-focused) {
		outline: none;
	}
	.codemirror-wrapper :global(.cm-focused:has(:focus-visible)) {
		outline: 2px solid rgb(var(--color-primary-500));
		outline-offset: -2px;
	}
</style>
