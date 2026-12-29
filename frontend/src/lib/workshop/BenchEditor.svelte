<script>
	// Dedicated CodeMirror Lua editor for Workshop Bench:
	// - Lua syntax highlighting (`luaLanguage`)
	// - Live contract-driven autocomplete (`workshopAutocomplete`, no manual AC button)
	// - Word wrap toggle and Prettify (via `lib/prettify/client.js`, undoable)
	// - Immediate change dispatch (zero debounce lag) and Vim mode support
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

	/** Unique identity of the active snippet (`scope:id`); changing it resets undo history. */
	export let docId = "";
	/** Current Lua source text. */
	export let value = "";
	/** Autocomplete VM scope: `"routes"` for scripts, `"hooks"` for hooks. */
	export let vm = "routes";
	/** Whether lines wrap in the editor. */
	export let wrap = true;
	/** Read-only guard if needed. */
	export let readonly = false;

	const dispatch = createEventDispatcher();

	let hostEl;
	let view = null;
	const tracked = { docId, text: value };
	let applyingExternal = false;

	const compartments = createWorkshopCompartments();

	$: values = workshopCompartmentValues({
		light: $modeCurrent,
		lang: "lua",
		acKind: "lua",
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

	/** Replaces the editor document as an undoable edit (e.g. Prettify or Load snapshot). */
	export function replaceText(nextText) {
		if (!view) return;
		const current = view.state.doc.toString();
		if (current === nextText) return;
		view.dispatch({
			changes: { from: 0, to: current.length, insert: nextText },
		});
	}

	/** Runs the whitespace-only Lua formatter and applies it as an undoable edit. */
	export async function prettifyLua() {
		if (!view) return false;
		const current = view.state.doc.toString();
		const formatted = await runPrettify(current, { from: 0, format: "lua" });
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

	// Switching snippets loads a fresh EditorState (clean undo stack).
	// External updates to the same snippet (e.g. Load snapshot / Revert / SSE)
	// update the document cleanly without losing focus/config or reverting user typing.
	$: if (view) syncFromProps(docId, value);

	$: if (view) {
		view.dispatch({
			effects: [
				compartments.theme.reconfigure(values.theme),
				compartments.ac.reconfigure(values.ac),
				compartments.wrap.reconfigure(values.wrap),
				compartments.vim.reconfigure(values.vim),
				compartments.ro.reconfigure(values.ro),
			],
		});
	}
</script>

<div class="bench-editor h-full min-h-0 w-full overflow-hidden" bind:this={hostEl} data-testid="workshop-bench-editor"></div>

<style>
	.bench-editor :global(.cm-editor) {
		height: 100%;
	}
	.bench-editor :global(.cm-focused) {
		outline: none;
	}
	.bench-editor :global(.cm-focused:has(:focus-visible)) {
		outline: 2px solid rgb(var(--color-primary-500));
		outline-offset: -2px;
	}
</style>
