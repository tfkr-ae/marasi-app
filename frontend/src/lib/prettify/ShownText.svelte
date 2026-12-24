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

	$: hasDoc = shown && shown.doc !== null;
	// Retain the last loaded document and shortBody flag while the next pair's
	// text is in flight so DrawerEditor does ONE state swap per pair switch
	// instead of swapping to "" and then to the new pair.
	let keptDoc = "";
	let keptShortBody = true;
	$: if (hasDoc) {
		keptDoc = shown.doc;
		keptShortBody = isShortBody(shown.bodyLength ?? 0);
	}
</script>

<!-- Keep DrawerEditor mounted once created so switching pairs swaps
     EditorState via view.setState instead of destroying and rebuilding
     CodeMirror's DOM/theme on every pair step or Prettify worker wait. -->
<div class="relative flex h-full min-h-0 flex-1 flex-col">
	{#if hasDoc && shown.tooLarge}<PrettifyTooLarge size={shown.tooLarge} {onAnyway} />{/if}
	<div class="min-h-0 flex-1" class:invisible={!hasDoc}>
		<DrawerEditor
			value={keptDoc}
			shortBody={keptShortBody}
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
	{#if !hasDoc && shown?.skeleton}
		<div class="absolute inset-0 z-10 bg-surface-50 dark:bg-surface-900">
			<PrettifySkeleton />
		</div>
	{/if}
</div>
