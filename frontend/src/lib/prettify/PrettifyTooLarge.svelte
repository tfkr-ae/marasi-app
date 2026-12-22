<script>
	// The strip over a text that stays raw because its body is over the limit
	// (PRETTIFY_LIMIT), with the offer to prettify it anyway.
	import { formatSize } from "../ledger/table.js";

	/** The raw body's length. */
	export let size;
	export let onAnyway = () => {};
</script>

<div
	class="prettify-too-large flex h-6 flex-none items-center justify-between gap-2 border-b border-surface-300-600-token bg-surface-50 px-2.5 text-3xs dark:bg-surface-900"
	role="status"
>
	<span class="truncate opacity-75">{formatSize(size)} · not prettified</span>
	<button type="button" class="flex-none text-primary-500 hover:underline" on:click={onAnyway}>Prettify anyway</button>
</div>
