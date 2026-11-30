<script>
	// The border after a Ledger header cell (LedgerTable.svelte): drag it to
	// resize, or double-click it to fit the column on its left. A 12px hit
	// area centred on the cell's right edge. Its click never reaches the
	// header, which would sort.
</script>

<!-- svelte-ignore a11y-no-static-element-interactions a11y-click-events-have-key-events -->
<span
	class="ledger-border group absolute -right-[6px] top-0 z-20 flex h-full w-[12px] cursor-col-resize items-center justify-center !p-0"
	style="touch-action: none"
	title="Drag to resize · double-click to fit"
	aria-hidden="true"
	on:pointerdown
	on:click|stopPropagation
>
	<span class="h-full w-px bg-surface-300 group-hover:w-[2px] group-hover:bg-primary-500 dark:bg-surface-600"></span>
</span>
