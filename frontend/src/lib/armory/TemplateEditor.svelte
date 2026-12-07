<script>
	// The raw request template, with Armory's placeholder completion. Fills
	// its container; the parent sets the height. `focus()` puts the cursor
	// in it.
	import CodeMirror from "svelte-codemirror-editor";
	import { httpHighlighting } from "../httpHighlight.js";
	import { editorTheme } from "../editorTheme.js";
	import { findMemory } from "../editorFindMemory.js";
	import { editorVim } from "../editorVimApp.js";
	import { autocompletion } from "@codemirror/autocomplete";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { armoryCompletionSource } from "../autocomplete/armory";
	import { armoryMarkerWrap } from "./templateEditor.js";
	import { longStrings } from "../longStrings.js";
	import { lineWrap, marasiConfig } from "../../stores";

	export let value = "";
	export let framing = "";

	let container;

	export function focus() {
		container?.querySelector(".cm-content")?.focus();
	}
</script>

<div bind:this={container} class="armory-editor h-full min-h-0 overflow-hidden dark:bg-[#282c34]">
	<CodeMirror
		bind:value
		class="text-xs"
		styles={{ "&": { fontSize: "0.6875rem" } }}
		theme={editorTheme($modeCurrent)}
		extensions={[
			...httpHighlighting({ mode: $marasiConfig.SyntaxMode, armory: true, framing }),
			...($marasiConfig.VimEnabled ? editorVim() : []),
			armoryMarkerWrap,
			autocompletion({ override: [armoryCompletionSource] }),
			longStrings({ wrap: $lineWrap, mode: $marasiConfig.WrapMode }),
			...findMemory("armory:template"),
		]}
	/>
</div>

<style>
	.armory-editor :global(.codemirror-wrapper),
	.armory-editor :global(.cm-editor) {
		height: 100%;
	}
</style>
