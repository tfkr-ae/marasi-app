<script>
	// A message's bytes as hex, with offsets and readable characters beside
	// it: 16 to a row, or 8 where 16 don't fit. With `onInput` the hex is
	// typed in (hexEditing.js), with an undo of its own; without, it only shows.
	import { onDestroy, onMount } from "svelte";
	import { EditorState, StateEffect } from "@codemirror/state";
	import { EditorView } from "@codemirror/view";
	import { decodeBase64Bytes, encodeBase64Bytes } from "../service/bytes.js";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";
	import { hexToBytes, layHex } from "./hex.js";
	import { hexEditing, setPerRow } from "./hexEditing.js";

	/** The bytes, or null for `typed`, which isn't whole hex. Bytes that aren't the ones on show load, and start a new undo history. */
	export let base64;
	export let typed = "";
	/** (text, undone) => {}: the hex as it is after an edit, whole or not, and whether that was an undo or a redo. */
	export let onInput = null;
	export let label = "Bytes in hex";
	export let theme = [];

	const WIDE = 16;
	const NARROW = 8;

	let frame;
	let ruler;
	let element;
	let view = null;
	let perRow = WIDE;

	const extensions = () => [
		COMPACT_EDITOR_THEME,
		theme,
		EditorState.readOnly.of(!onInput),
		EditorView.editable.of(Boolean(onInput)),
		EditorView.contentAttributes.of({ "aria-label": label, tabindex: "0" }),
		EditorView.updateListener.of(({ docChanged, state, transactions }) => {
			if (docChanged) onInput?.(state.doc.toString(), transactions.some((tr) => tr.isUserEvent("undo") || tr.isUserEvent("redo")));
		}),
		hexEditing({ perRow }),
	];

	const open = () =>
		EditorState.create({ doc: base64 === null ? typed : layHex(decodeBase64Bytes(base64) ?? new Uint8Array(), perRow), extensions: extensions() });

	function shows(base64, typed) {
		const text = view.state.doc.toString();
		if (base64 === null) return text === typed;
		const bytes = hexToBytes(text);
		return bytes !== null && encodeBase64Bytes(bytes) === base64;
	}
	function follow(base64, typed) {
		if (view && !shows(base64, typed)) view.setState(open());
	}
	$: follow(base64, typed);
	// Svelte takes an object prop as changed on every update, even the same one.
	let shownTheme = theme;
	$: if (view && theme !== shownTheme) {
		shownTheme = theme;
		view.dispatch({ effects: StateEffect.reconfigure.of(extensions()) });
	}

	function fit() {
		// Hidden, as by another pane on a phone's track, it has no width.
		if (!frame.clientWidth) return;
		perRow = ruler.offsetWidth <= frame.clientWidth ? WIDE : NARROW;
		if (view) setPerRow(view, perRow);
	}

	let resized;
	onMount(() => {
		fit();
		view = new EditorView({ parent: element, state: open() });
		// The ruler's width follows Text size.
		resized = new ResizeObserver(fit);
		resized.observe(frame);
		resized.observe(ruler);
	});
	onDestroy(() => {
		resized?.disconnect();
		view?.destroy();
	});
</script>

<div class="lp-hex relative" bind:this={frame}>
	<!-- As wide as a row of 16: offset, hex and text. -->
	<span class="invisible absolute left-0 top-0 h-0 overflow-hidden whitespace-pre text-2xs" style="font-family: monospace" aria-hidden="true" bind:this={ruler}
		>{"0".repeat(4 + WIDE * 4 + 2)}<span class="inline-block w-5"></span></span
	>
	<div bind:this={element}></div>
</div>

<style>
	.lp-hex :global(.cm-focused) {
		outline: none;
	}
</style>
