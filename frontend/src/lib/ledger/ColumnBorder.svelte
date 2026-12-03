<script>
	// The border after a Ledger header cell (LedgerTable.svelte): drag it to
	// resize, or double-click (double-tap) it to fit the column on its left.
	// A hit area centred on the cell's right edge, 12px wide, or 24px for a
	// finger on a phone (`touch`). Its click never reaches the header, which
	// would sort. A border that can't resize (`fixed`, see `canResize`) is
	// only the line: no resize cursor, and its presses go to the header.

	/** True on a phone: a finger-wide hit area and no hover title. */
	export let touch = false;
	/** True when no drag on this border can change a width. */
	export let fixed = false;
</script>

<!-- svelte-ignore a11y-no-static-element-interactions a11y-click-events-have-key-events -->
<span
	class="ledger-border group absolute top-0 z-20 flex h-full items-center justify-center !p-0 {fixed
		? 'pointer-events-none'
		: 'cursor-col-resize'} {touch ? '-right-[12px] w-[24px]' : '-right-[6px] w-[12px]'}"
	style="touch-action: none"
	title={touch || fixed ? undefined : "Drag to resize · double-click to fit"}
	aria-hidden="true"
	on:pointerdown
	on:click|stopPropagation
>
	<!-- Hover shows the 2px primary line after the resize handles' pause (app.css, .resize-handle). -->
	<span
		class="h-full w-px bg-surface-300 transition-[width,background-color] duration-100 group-hover:w-[2px] group-hover:bg-primary-500 group-hover:delay-150 dark:bg-surface-600"
	></span>
</span>
