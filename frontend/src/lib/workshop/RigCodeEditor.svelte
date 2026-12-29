<script>
	// Multi-language CodeMirror 6 editor for Workshop → Rigs:
	// - Syntax highlighting for Lua, JSON, HTML, CSS, JS, XML, and plain text
	// - Live contract / manifest / SDK / CSS autocomplete (`workshopAutocomplete`)
	// - Word wrap toggle and undoable Prettify (`lib/prettify/client.js`)
	// - Read-only support for `index.json` and locked minified HTML files
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { EditorView } from "@codemirror/view";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { editorVim } from "../editorVimApp.js";
	import { prettify as runPrettify } from "../prettify/client.js";
	import { marasiConfig } from "../../stores.js";
	import {
		buildWorkshopEditorState,
		createWorkshopCompartments,
		workshopCompartmentValues,
	} from "./editorExtensions.js";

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
	const tracked = { docId, text: value };
	let applyingExternal = false;

	const compartments = createWorkshopCompartments();

	$: values = workshopCompartmentValues({
		light: $modeCurrent,
		lang,
		acKind,
		vm,
		wrap,
		vimExtension: $marasiConfig?.VimEnabled ? editorVim() : [],
		readonly,
	});

	function buildState(text) {
		return buildWorkshopEditorState({
			doc: text,
			compartments,
			values,
			onChange: (next) => {
				if (applyingExternal) return;
				tracked.text = next;
				dispatch("change", next);
			},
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

	function syncFromProps(nextDocId, nextValue) {
		if (!view) return;
		if (nextDocId !== tracked.docId) {
			tracked.docId = nextDocId;
			tracked.text = nextValue;
			view.setState(buildState(nextValue));
			return;
		}
		if (nextValue !== tracked.text) {
			const current = view.state.doc.toString();
			tracked.text = nextValue;
			if (current === nextValue) return;
			applyingExternal = true;
			try {
				view.dispatch({
					changes: { from: 0, to: current.length, insert: nextValue },
				});
			} finally {
				applyingExternal = false;
			}
		}
	}

	onMount(() => {
		tracked.docId = docId;
		tracked.text = value;
		view = new EditorView({
			parent: hostEl,
			state: buildState(value),
		});
	});

	onDestroy(() => {
		view?.destroy();
		view = null;
	});

	$: if (view) syncFromProps(docId, value);

	$: if (view) {
		view.dispatch({
			effects: [
				compartments.theme.reconfigure(values.theme),
				compartments.lang.reconfigure(values.lang),
				compartments.ac.reconfigure(values.ac),
				compartments.wrap.reconfigure(values.wrap),
				compartments.vim.reconfigure(values.vim),
				compartments.ro.reconfigure(values.ro),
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
	.rig-editor :global(.cm-focused:has(:focus-visible)) {
		outline: 2px solid rgb(var(--color-primary-500));
		outline-offset: -2px;
	}
</style>
