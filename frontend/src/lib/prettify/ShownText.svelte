<script>
	// Draws what `createShownText` (shownText.js) says a read-only pane shows:
	// the text in the Ledger drawer's editor, nothing while the text is on its
	// way, then a skeleton. A body over the limit gets a strip that offers to
	// prettify it anyway. It fills its pane; the editor props are DrawerEditor's.
	import DrawerEditor from "../ledger/DrawerEditor.svelte";
	import PrettifySkeleton from "./PrettifySkeleton.svelte";
	import PrettifyTooLarge from "./PrettifyTooLarge.svelte";
	import { isShortBody } from "../httpHighlight.js";

	/** The store's state. */
	export let shown;
	/** Its `prettifyAnyway`. */
	export let onAnyway = () => {};
	/** "http", or a bare body's CodeMirror language (null for none). */
	export let lang = "http";
	export let syntaxMode = undefined;
	export let wrap = false;
	export let findButton = true;
	export let findKey = undefined;
	export let matchTerms = null;
	export let matchColor = undefined;

	$: shortBody = isShortBody(shown.bodyLength);
</script>

{#if shown.doc !== null}
	<div class="flex h-full min-h-0 flex-1 flex-col">
		{#if shown.tooLarge}<PrettifyTooLarge size={shown.tooLarge} {onAnyway} />{/if}
		<div class="min-h-0 flex-1">
			<DrawerEditor
				value={shown.doc}
				{shortBody}
				{lang}
				{syntaxMode}
				{wrap}
				{findButton}
				{findKey}
				{matchTerms}
				{matchColor}
				on:matches
				on:suspend
			/>
		</div>
	</div>
{:else if shown.skeleton}
	<PrettifySkeleton />
{/if}
