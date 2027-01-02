<script context="module">
	// The position of the text at the top of the pane `view` scrolls in, null at its start.
	function topOf(view) {
		for (let el = view.scrollDOM; el; el = el.parentElement) {
			if (el.scrollHeight <= el.clientHeight || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
			if (el.scrollTop <= 0) return null;
			return view.posAtCoords({ x: view.contentDOM.getBoundingClientRect().left + 1, y: el.getBoundingClientRect().top + 4 }, false);
		}
		return null;
	}
</script>

<script>
	// The editor for a text that is sent: a Launchpad draft, a held Checkpoint
	// item, an injected message. It reports every change of its text at once,
	// and its Prettify is an edit (editableText.js). The pane's PaneToggles
	// draws the button: `prettifiable={status.offered}`, `prettified={status.prettified}`,
	// `busy={status.pending}` and `on:prettify={editor.togglePrettify}`.
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { basicSetup } from "codemirror";
	import { EditorState, StateEffect } from "@codemirror/state";
	import { EditorView, keymap } from "@codemirror/view";
	import { indentWithTab } from "@codemirror/commands";
	import { indentUnit } from "@codemirror/language";
	import { messageBody } from "../httpHighlight.js";
	import { shortParses } from "../shortParses.js";
	import { createEditableText } from "./editableText.js";
	import * as client from "./client.js";
	import PrettifyTooLarge from "./PrettifyTooLarge.svelte";

	/** Whose text it is, the same wherever that text shows, so its Prettify can still be turned off after it was closed. */
	export let id;
	/** The text. Another text or `id` than the editor holds loads it, and starts a new undo history. */
	export let value = "";
	/** A bare message's body format (null for none); undefined for an HTTP message. */
	export let format = undefined;
	/** What finds the text's body, what prettifies and compacts it, and whether that is offered, for a text that is more than a message (createEditableText). `prettify`, `compact` and `offer` are read once. */
	export let bodyOf = (text) => (format === undefined ? messageBody(text) : { from: 0, format });
	export let prettify = client.prettifyToSend;
	export let compact = client.compact;
	export let offer = client.sendOffer;
	/** What keeps an HTTP message's Content-Length right while its body is typed in (createEditableText). Read once. */
	export let followLength = undefined;
	export let readonly = false;
	export let theme = [];
	export let extensions = [];
	/** Its Prettify, for the pane's header: `createEditableText`'s state. Bind it; don't set it. */
	export let status = { offered: false, prettified: false, pending: false, tooLarge: 0 };
	let classes = "";
	export { classes as class };

	const dispatch = createEventDispatcher();
	let element;
	let view = null;
	let shown = value;
	let shownId = id;

	const pane = createEditableText({
		bodyOf: (text) => bodyOf(text),
		isMessage: () => format === undefined,
		followLength,
		prettify,
		compact,
		offer,
		topOf,
		onChange(text) {
			shown = text;
			dispatch("change", text);
		},
	});
	const unsubscribe = pane.subscribe((state) => (status = state));

	/** What the Prettify button does. */
	export const togglePrettify = () => pane.toggle();
	/** Turns Prettify on or off. */
	export const setPrettify = (on) => pane.set(on);
	/** Ends a scan, so the text stays as it shows. */
	export const cancelPrettify = () => pane.cancel();
	/** Puts a text in this one's place as an edit, which undo takes back (`alone`: in a step of its own). Setting `value` loads it instead. */
	export const replaceText = (text, options) => pane.replaceText(text, options);
	/** Applies raw-offset change specs as one undoable CodeMirror transaction, preserving line endings and Content-Length. */
	export const applyChanges = (changes, options) => pane.applyChanges(changes, options);
	/** Dispatches CodeMirror StateEffects (such as highlight decorations or scrollIntoView) onto the active EditorView. */
	export const dispatchEffects = (effects) => view?.dispatch({ effects });
	export const focus = () => view?.focus();

	$: config = [
		indentUnit.of("  "),
		EditorView.editable.of(!readonly),
		EditorState.readOnly.of(readonly),
		basicSetup,
		keymap.of([indentWithTab]),
		theme,
		...extensions,
		shortParses,
		pane.extension,
	];

	function open(create) {
		shown = value;
		shownId = id;
		pane.load({ id, text: value, readonly });
		create(EditorState.create({ doc: value, extensions: config }));
		pane.opened(view);
	}
	// Svelte takes an array prop as changed on every update, even the same one,
	// and a new configuration parses the whole text again.
	let configured = [];
	function follow(config) {
		const given = [extensions, theme, readonly];
		const same = given.every((one, i) => one === configured[i]);
		configured = given;
		if (value !== shown || id !== shownId) open((state) => view.setState(state));
		else if (!same) view.dispatch({ effects: StateEffect.reconfigure.of(config) });
	}
	$: if (view) follow(config, value, id);
	$: if (view) refresh(format, bodyOf);
	const refresh = () => pane.refresh();

	onMount(() => {
		configured = [extensions, theme, readonly];
		open((state) => (view = new EditorView({ parent: element, state })));
	});
	onDestroy(() => {
		unsubscribe();
		pane.destroy();
		view?.destroy();
	});
</script>

{#if status.tooLarge}
	<div class="sticky top-0 z-10"><PrettifyTooLarge size={status.tooLarge} onAnyway={pane.prettifyAnyway} /></div>
{/if}
<div class="codemirror-wrapper {classes}" bind:this={element}></div>

<style>
	.codemirror-wrapper :global(.cm-focused) {
		outline: none;
	}
</style>
