<script context="module">
	import { autocompletion } from "@codemirror/autocomplete";
	import { armoryCompletionSource } from "../autocomplete/armory";
	import { findMemory } from "../editorFindMemory.js";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";

	const armoryCompletion = autocompletion({ override: [armoryCompletionSource] });
	const armoryFind = findMemory("armory:template");
</script>

<script>
	// The raw request template, with Armory's placeholder completion, under a
	// bar with its Prettify and Wrap lines. Fills its container; the parent
	// sets the height. `focus()` puts the cursor in it.
	import PaneToggles from "../components/PaneToggles.svelte";
	import EditableText from "../prettify/EditableText.svelte";
	import { compactTemplate, prettifyTemplate, templateOffer } from "../prettify/client.js";
	import { httpHighlighting } from "../httpHighlight.js";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { templateBody } from "./templateBody.js";
	import { isMessageFraming } from "../httpHighlight/framedBodyParser.js";
	import { templateLengthFollows } from "../prettify/templateLengthFollows.js";
	import { armoryMarkerWrap } from "./templateEditor.js";
	import { longStrings } from "../longStrings.js";
	import { marasiConfig, paneWrap } from "../../stores";

	/** The template's ID. */
	export let id;
	export let value = "";
	export let framing = "";
	/** The menu context whose keys the buttons' tooltips name. */
	export let context = "armory.page";

	let editor;
	let status = { offered: false, prettified: false, pending: false };
	let wrapPaused = false;
	const onSuspend = (suspended) => (wrapPaused = suspended);

	/** What the Prettify button does. */
	export const togglePrettify = () => editor.togglePrettify();
	/** Whether the Prettify button shows. */
	export const prettifyOffered = () => status.offered;
	/** Ends a scan: what is saved or run is the text on show, and it stays. */
	export const cancelPrettify = () => editor.cancelPrettify();
	export const focus = () => editor.focus();

	$: bodyOf = (text) => templateBody(text, framing);
	// Marasi works out the length of a body of messages itself.
	const followLength = (follows) => templateLengthFollows(() => follows() && !isMessageFraming(framing), (text) => templateBody(text, framing));

	$: theme = editorTheme($modeCurrent);
	$: extensions = [
		COMPACT_EDITOR_THEME,
		...httpHighlighting({ mode: $marasiConfig.SyntaxMode, armory: true, framing }),
		...($marasiConfig.VimEnabled ? editorVim() : []),
		armoryMarkerWrap,
		armoryCompletion,
		longStrings({ wrap: $paneWrap.request, mode: $marasiConfig.WrapMode, onSuspend }),
		...armoryFind,
	];
</script>

<div class="flex h-full min-h-0 flex-col" data-pane-side="template">
	<div class="flex h-7 flex-none items-center justify-between border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900">
		<span class="font-bold">Request</span>
		<PaneToggles
			side="request"
			{context}
			prettifiable={status.offered}
			prettified={status.prettified}
			busy={status.pending}
			on:prettify={togglePrettify}
			{wrapPaused}
		/>
	</div>
	<div class="armory-editor flex min-h-0 flex-1 flex-col overflow-hidden dark:bg-[#282c34]">
		<EditableText
			bind:this={editor}
			bind:status
			id="armory:{id}"
			{value}
			{bodyOf}
			{followLength}
			prettify={prettifyTemplate}
			compact={compactTemplate}
			offer={templateOffer}
			on:change={(event) => (value = event.detail)}
			class="min-h-0 flex-1 text-xs"
			{theme}
			{extensions}
		/>
	</div>
</div>

<style>
	.armory-editor :global(.cm-editor) {
		height: 100%;
	}
</style>
