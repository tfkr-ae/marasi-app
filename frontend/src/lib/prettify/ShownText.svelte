<script>
	// Draws what `createShownText` (shownText.js) says a read-only pane shows:
	// the text in the Ledger drawer's editor, nothing while the text is on its
	// way, then a skeleton. A body over the limit gets a strip that offers to
	// prettify it anyway. It fills its pane; the editor props are DrawerEditor's.
	import DrawerEditor from "../ledger/DrawerEditor.svelte";
	import { formatSize } from "../ledger/table.js";
	import { isShortBody } from "../httpHighlight.js";

	/** The store's state. */
	export let shown;
	/** Its `prettifyAnyway`. */
	export let onAnyway = () => {};
	export let lang = "http";
	export let syntaxMode = undefined;
	export let wrap = false;
	export let findButton = true;
	export let findKey = undefined;
	export let matchTerms = null;
	export let matchColor = undefined;

	// Uneven, as the lines of a body are.
	const LINES = [38, 52, 46, 30, 12, 24, 58, 44, 62, 36, 50, 20];

	$: shortBody = isShortBody(shown.bodyLength);
</script>

{#if shown.doc !== null}
	<div class="flex h-full min-h-0 flex-1 flex-col">
		{#if shown.tooLarge}
			<div
				class="prettify-too-large flex h-6 flex-none items-center justify-between gap-2 border-b border-surface-300-600-token bg-surface-50 px-2.5 text-3xs dark:bg-surface-900"
				role="status"
			>
				<span class="truncate opacity-75">{formatSize(shown.tooLarge)} · not prettified</span>
				<button type="button" class="flex-none text-primary-500 hover:underline" on:click={onAnyway}>Prettify anyway</button>
			</div>
		{/if}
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
	<div class="prettify-skeleton flex h-full min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3" role="status" aria-label="Prettifying">
		{#each LINES as width}
			<span class="block h-2 flex-none animate-pulse bg-surface-300 dark:bg-surface-400/40" style="width: {width}%"></span>
		{/each}
	</div>
{/if}
