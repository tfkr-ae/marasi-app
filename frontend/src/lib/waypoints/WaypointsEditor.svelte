<script>
	// Direct CodeMirror 6 hosts-style editor for Settings → Waypoints.
	// Uses EditorView + Compartments directly (not svelte-codemirror-editor) so
	// edits emit synchronously and immediate ⌘S / Save clicks never submit stale text.
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { EditorView } from "@codemirror/view";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { editorVim } from "../editorVimApp.js";
	import { marasiConfig } from "../../stores.js";
	import {
		buildWaypointsEditorState,
		createWaypointsCompartments,
		waypointsCompartmentValues,
	} from "./editorExtensions.js";

	/** Current hosts text shown in the editor. */
	export let value = "";
	/** 1-based line numbers to highlight inline as errors. */
	export let errorLines = [];
	/** Bumped when switching projects or loading fresh state to reset undo history. */
	export let resetKey = 0;

	const dispatch = createEventDispatcher();

	let hostEl;
	let view = null;
	const tracked = { resetKey, text: value };
	let applyingExternal = false;

	const compartments = createWaypointsCompartments();

	$: values = waypointsCompartmentValues({
		light: $modeCurrent,
		vimExtension: $marasiConfig?.VimEnabled ? editorVim() : [],
		errorLines,
	});

	function buildState(text) {
		return buildWaypointsEditorState({
			doc: text,
			compartments,
			values,
			onChange: (next) => {
				if (applyingExternal) return;
				tracked.text = next;
				dispatch("change", next);
			},
			onSave: () => dispatch("save"),
		});
	}

	/** Focuses the CodeMirror editor. */
	export function focus() {
		view?.focus();
	}

	function syncFromProps(nextResetKey, nextValue) {
		if (!view) return;
		if (nextResetKey !== tracked.resetKey) {
			tracked.resetKey = nextResetKey;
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
		tracked.resetKey = resetKey;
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

	$: if (view) syncFromProps(resetKey, value);

	$: if (view) {
		view.dispatch({
			effects: [
				compartments.theme.reconfigure(values.theme),
				compartments.vim.reconfigure(values.vim),
				compartments.errors.reconfigure(values.errors),
			],
		});
	}
</script>

<div
	class="waypoints-editor h-full min-h-0 w-full overflow-hidden"
	bind:this={hostEl}
	data-testid="waypoints-editor"
></div>

<style>
	.waypoints-editor :global(.cm-editor) {
		height: 100%;
	}
	.waypoints-editor :global(.cm-focused) {
		outline: none;
	}
	.waypoints-editor :global(.cm-focused:has(:focus-visible)) {
		outline: 2px solid rgb(var(--color-primary-500));
		outline-offset: -2px;
	}
</style>
