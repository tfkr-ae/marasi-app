<script>
	// Dedicated CodeMirror Lua editor for Workshop Bench:
	// - Lua syntax highlighting (`luaLanguage`)
	// - Live contract-driven autocomplete (`workshopAutocomplete`, no manual AC button)
	// - Word wrap toggle and Prettify (via `lib/prettify/client.js`, undoable)
	// - Immediate change dispatch (zero debounce lag) and Vim mode support
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { basicSetup } from "codemirror";
	import { Compartment, EditorState } from "@codemirror/state";
	import { EditorView, keymap } from "@codemirror/view";
	import { indentWithTab } from "@codemirror/commands";
	import { indentUnit } from "@codemirror/language";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { autocompleteTheme, workshopAutocomplete } from "../autocomplete/autocomplete.js";
	import { COMPACT_EDITOR_THEME, luaLanguage } from "../editorLua.js";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { prettify as runPrettify } from "../prettify/client.js";
	import { marasiConfig } from "../../stores.js";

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
	let currentDocId = docId;
	let lastText = value;

	const themeComp = new Compartment();
	const acComp = new Compartment();
	const wrapComp = new Compartment();
	const vimComp = new Compartment();
	const roComp = new Compartment();

	const fillTheme = EditorView.theme({
		"&": { height: "100%" },
		".cm-scroller": { overflow: "auto", overscrollBehavior: "contain" },
	});

	$: activeTheme = editorTheme($modeCurrent);
	$: activeAc = workshopAutocomplete({ kind: "lua", vm });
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
				luaLanguage,
				COMPACT_EDITOR_THEME,
				autocompleteTheme,
				fillTheme,
				themeComp.of(activeTheme),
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

	/** Replaces the editor document as an undoable edit (e.g. Prettify or Load snapshot). */
	export function replaceText(nextText) {
		if (!view) return;
		const current = view.state.doc.toString();
		if (current === nextText) return;
		lastText = nextText;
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

	// Switching snippets loads a fresh EditorState (clean undo stack).
	// External updates to the same snippet (e.g. Load snapshot / Revert / SSE)
	// update the document cleanly without losing focus/config.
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
				acComp.reconfigure(activeAc),
				wrapComp.reconfigure(activeWrap),
				vimComp.reconfigure(activeVim),
				roComp.reconfigure(activeRo),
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
</style>
