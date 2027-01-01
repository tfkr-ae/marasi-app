<script>
	// Direct CodeMirror 6 hosts-style editor for Settings → Waypoints.
	// Uses EditorView + Compartments directly (not svelte-codemirror-editor) so
	// edits emit synchronously and immediate ⌘S / Save clicks never submit stale text.
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { EditorView } from "@codemirror/view";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { marasiConfig } from "../../stores.js";
	import {
		buildWaypointsEditorState,
		createWaypointsCompartments,
		errorLineDecorations,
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
	let applied = { light: null, vimEnabled: null, errorKey: null };
	let applyingExternal = false;

	const compartments = createWaypointsCompartments();

	$: light = Boolean($modeCurrent);
	$: vimEnabled = Boolean($marasiConfig?.VimEnabled);
	$: errorKey = errorLines.join(",");

	function buildState(text) {
		applied = { light, vimEnabled, errorKey };
		return buildWaypointsEditorState({
			doc: text,
			compartments,
			values: waypointsCompartmentValues({
				light,
				vimExtension: vimEnabled ? editorVim() : [],
				errorLines,
			}),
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

	function syncCompartments(nextLight, nextVim, nextErrorKey, nextErrorLines) {
		if (!view) return;
		const effects = [];
		if (nextLight !== applied.light) {
			applied.light = nextLight;
			effects.push(compartments.theme.reconfigure(editorTheme(nextLight)));
		}
		if (nextVim !== applied.vimEnabled) {
			applied.vimEnabled = nextVim;
			effects.push(compartments.vim.reconfigure(nextVim ? editorVim() : []));
		}
		if (nextErrorKey !== applied.errorKey) {
			applied.errorKey = nextErrorKey;
			effects.push(compartments.errors.reconfigure(errorLineDecorations(nextErrorLines)));
		}
		if (effects.length > 0) {
			view.dispatch({ effects });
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
	$: if (view) syncCompartments(light, vimEnabled, errorKey, errorLines);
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
