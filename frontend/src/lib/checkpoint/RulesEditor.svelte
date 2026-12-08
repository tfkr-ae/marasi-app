<script context="module">
	import { findMemory } from "../editorFindMemory.js";
	import { COMPACT_EDITOR_THEME, luaCompletion, luaLanguage } from "../editorLua.js";

	const rulesFind = findMemory("checkpoint:rules");
</script>

<script>
	// Checkpoint's Lua rules at full width, with Update rules. ● marks rules
	// that differ from the ones Checkpoint runs.
	import CodeMirror from "svelte-codemirror-editor";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { SquarePlay } from "lucide-svelte";
	import { checkpointCode, checkpointCodeApplied, interceptFlag, marasiConfig } from "../../stores";
	import { primaryVariant } from "../launchpad/format.js";

	export let onUpdate = () => {};

	$: primary = primaryVariant($modeCurrent);
	$: changed = $checkpointCode !== $checkpointCodeApplied;
	$: theme = editorTheme($modeCurrent);
	$: extensions = [COMPACT_EDITOR_THEME, ...($marasiConfig.VimEnabled ? editorVim() : []), luaLanguage, luaCompletion, ...rulesFind];

	let editor;
	/** Focuses the rules editor. */
	export function focusEditor() {
		editor?.focus();
	}
</script>

<div class="flex h-full min-h-0 flex-col">
	<div class="cp-rules min-h-0 flex-1 overflow-auto dark:bg-[#282c34]">
		<CodeMirror
			bind:value={$checkpointCode}
			on:ready={(event) => (editor = event.detail)}
			class="text-xs"
			{theme}
			{extensions}
		/>
	</div>
	<div class="flex items-center justify-end gap-3 border-t border-surface-500/30 px-3 py-1.5 text-2xs">
		{#if changed}<span class="cp-rules-changed opacity-60">Not applied</span>{/if}
		{#if $interceptFlag}<span class="opacity-60">Intercept all is on</span>{/if}
		<button class="cp-update-rules btn btn-sm {primary}" on:click={onUpdate}>
			<SquarePlay size={14} class="mr-1" />Update rules
		</button>
	</div>
</div>
