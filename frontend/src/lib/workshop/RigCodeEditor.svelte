<script>
	// Multi-language CodeMirror 6 editor for Workshop → Rigs:
	// - Syntax highlighting for Lua, JSON, HTML, CSS, JS, XML, and plain text
	// - Live contract / manifest / SDK / CSS autocomplete (`workshopAutocomplete` + `autocompleteTheme`)
	// - Word wrap toggle and undoable Prettify (`lib/prettify/client.js`)
	// - Read-only support for `index.json` and locked minified HTML files
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { basicSetup } from "codemirror";
	import { Compartment, EditorState } from "@codemirror/state";
	import { EditorView, keymap } from "@codemirror/view";
	import { indentWithTab } from "@codemirror/commands";
	import { indentUnit } from "@codemirror/language";
	import { css } from "@codemirror/lang-css";
	import { html } from "@codemirror/lang-html";
	import { javascript } from "@codemirror/lang-javascript";
	import { json } from "@codemirror/lang-json";
	import { xml } from "@codemirror/lang-xml";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { autocompleteTheme, workshopAutocomplete } from "../autocomplete/autocomplete.js";
	import { COMPACT_EDITOR_THEME, luaLanguage } from "../editorLua.js";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { prettify as runPrettify } from "../prettify/client.js";
	import { marasiConfig } from "../../stores.js";

	/** Unique identity of the active file (`rigId:path`); changing it resets undo history. */
	export let docId = "";
	/** Current file text. */
	export let value = "";
	/** Language key: `"lua" | "json" | "html" | "css" | "js" | "xml" | "text"`. */
	export let lang = "lua";
	/** Autocomplete kind: `"lua" | "manifest" | "html" | "css" | "js" | null`. */
	export let acKind = "lua";
	/** Lua VM scope: `"hooks" | "routes" | "all"`. */
	export let vm = "all";
	/** Prettify formatter key (e.g. `"lua"`, `"json"`, `"html"`, `"css"`, `"js"`, `"xml"`, or `null`). */
	export let prettifyFormat = null;
	/** Whether lines wrap. */
	export let wrap = true;
	/** Whether the file is read-only (`index.json` or locked minified HTML). */
	export let readonly = false;

	const dispatch = createEventDispatcher();

	let hostEl;
	let view = null;
	let currentDocId = docId;
	let lastText = value;

	const themeComp = new Compartment();
	const langComp = new Compartment();
	const acComp = new Compartment();
	const wrapComp = new Compartment();
	const vimComp = new Compartment();
	const roComp = new Compartment();

	const fillTheme = EditorView.theme({
		"&": { height: "100%" },
		".cm-scroller": { overflow: "auto", overscrollBehavior: "contain" },
	});

	function languageExtension(kind) {
		switch (kind) {
			case "lua":
				return luaLanguage;
			case "json":
				return json();
			case "html":
				return html();
			case "css":
				return css();
			case "js":
				return javascript();
			case "xml":
				return xml();
			default:
				return [];
		}
	}

	$: activeTheme = editorTheme($modeCurrent);
	$: activeLang = languageExtension(lang);
	$: activeAc = !readonly && acKind ? workshopAutocomplete({ kind: acKind, vm }) : [];
	$: activeWrap = wrap ? EditorView.lineWrapping : [];
	$: activeVim = $marasiConfig?.VimEnabled ? editorVim() : [];
	$: activeRo = [EditorView.editable.of(!readonly), EditorState.readOnly.of(readonly)];

	function buildState(text) {
		return EditorState.create({
			doc: text,
			extensions: [
				indentUnit.of("  "),
				basicSetup,
				keymap.of([indentWithTab]),
				COMPACT_EDITOR_THEME,
				autocompleteTheme,
				fillTheme,
				themeComp.of(activeTheme),
				langComp.of(activeLang),
				acComp.of(activeAc),
				wrapComp.of(activeWrap),
				vimComp.of(activeVim),
				roComp.of(activeRo),
				EditorView.updateListener.of((update) => {
					if (!update.docChanged) return;
					const next = update.state.doc.toString();
					lastText = next;
					dispatch("change", next);
				}),
			],
		});
	}

	/** Focuses the CodeMirror editor. */
	export function focus() {
		view?.focus();
	}

	/** Replaces the editor document as an undoable edit. */
	export function replaceText(nextText) {
		if (!view) return;
		const current = view.state.doc.toString();
		if (current === nextText) return;
		lastText = nextText;
		view.dispatch({
			changes: { from: 0, to: current.length, insert: nextText },
		});
	}

	/** Formats the active document via `lib/prettify/client.js` as an undoable edit. */
	export async function prettifyActive() {
		if (!view || readonly || !prettifyFormat) return false;
		const current = view.state.doc.toString();
		const formatted = await runPrettify(current, { from: 0, format: prettifyFormat });
		if (formatted === current) return false;
		replaceText(formatted);
		return true;
	}

	onMount(() => {
		currentDocId = docId;
		lastText = value;
		view = new EditorView({
			parent: hostEl,
			state: buildState(value),
		});
	});

	onDestroy(() => {
		view?.destroy();
		view = null;
	});

	$: if (view && docId !== currentDocId) {
		currentDocId = docId;
		lastText = value;
		view.setState(buildState(value));
	} else if (view && value !== lastText) {
		replaceText(value);
	}

	$: if (view) {
		view.dispatch({
			effects: [
				themeComp.reconfigure(activeTheme),
				langComp.reconfigure(activeLang),
				acComp.reconfigure(activeAc),
				wrapComp.reconfigure(activeWrap),
				vimComp.reconfigure(activeVim),
				roComp.reconfigure(activeRo),
			],
		});
	}
</script>

<div class="rig-editor h-full min-h-0 w-full overflow-hidden" bind:this={hostEl} data-testid="workshop-rig-editor"></div>

<style>
	.rig-editor :global(.cm-editor) {
		height: 100%;
	}
	.rig-editor :global(.cm-focused) {
		outline: none;
	}
</style>
