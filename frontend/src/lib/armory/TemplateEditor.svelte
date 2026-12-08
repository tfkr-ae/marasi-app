<script context="module">
	import { autocompletion } from "@codemirror/autocomplete";
	import { armoryCompletionSource } from "../autocomplete/armory";
	import { findMemory } from "../editorFindMemory.js";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";

	const armoryCompletion = autocompletion({ override: [armoryCompletionSource] });
	const armoryFind = findMemory("armory:template");
</script>

<script>
	// The raw request template, with Armory's placeholder completion. Fills
	// its container; the parent sets the height. `focus()` puts the cursor
	// in it.
	import CodeMirror from "svelte-codemirror-editor";
	import { httpHighlighting } from "../httpHighlight.js";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { armoryMarkerWrap } from "./templateEditor.js";
	import { longStrings } from "../longStrings.js";
	import { lineWrap, marasiConfig } from "../../stores";

	export let value = "";
	export let framing = "";

	let container;

	$: theme = editorTheme($modeCurrent);
	$: extensions = [
		COMPACT_EDITOR_THEME,
		...httpHighlighting({ mode: $marasiConfig.SyntaxMode, armory: true, framing }),
		...($marasiConfig.VimEnabled ? editorVim() : []),
		armoryMarkerWrap,
		armoryCompletion,
		longStrings({ wrap: $lineWrap, mode: $marasiConfig.WrapMode }),
		...armoryFind,
	];

	export function focus() {
		container?.querySelector(".cm-content")?.focus();
	}
</script>

<div bind:this={container} class="armory-editor h-full min-h-0 overflow-hidden dark:bg-[#282c34]">
	<CodeMirror
		bind:value
		class="text-xs"
		{theme}
		{extensions}
	/>
</div>

<style>
	.armory-editor :global(.codemirror-wrapper),
	.armory-editor :global(.cm-editor) {
		height: 100%;
	}
</style>
