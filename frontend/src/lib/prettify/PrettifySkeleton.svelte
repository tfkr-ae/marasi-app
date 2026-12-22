<script>
	// The lines that stand in for a text while it is prettified, filling its
	// pane. They are uneven, as the lines of a body are.
	const LINES = [38, 52, 46, 30, 12, 24, 58, 44, 62, 36, 50, 20];
</script>

<div class="prettify-skeleton flex h-full min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3" role="status" aria-label="Prettifying">
	{#each LINES as width}
		<span class="block h-2 flex-none animate-pulse bg-surface-300 dark:bg-surface-400/40" style="width: {width}%"></span>
	{/each}
</div>
