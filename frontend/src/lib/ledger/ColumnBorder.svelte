<script>
	// The border after a Ledger header cell (LedgerTable.svelte): drag it to
	// resize, or double-click (double-tap) it to fit the column on its left.
	// A hit area centred on the cell's right edge, 12px wide, or 24px for a
	// finger on a phone (`touch`). Its click never reaches the header, which
	// would sort.

	/** True on a phone: a finger-wide hit area and no hover title. */
	export let touch = false;
</script>

<!-- svelte-ignore a11y-no-static-element-interactions a11y-click-events-have-key-events -->
<span
	class="ledger-border group absolute top-0 z-20 flex h-full cursor-col-resize items-center justify-center !p-0 {touch
		? '-right-[12px] w-[24px]'
		: '-right-[6px] w-[12px]'}"
	style="touch-action: none"
	title={touch ? undefined : "Drag to resize · double-click to fit"}
	aria-hidden="true"
	on:pointerdown
	on:click|stopPropagation
>
	<span class="h-full w-px bg-surface-300 group-hover:w-[2px] group-hover:bg-primary-500 dark:bg-surface-600"></span>
</span>
