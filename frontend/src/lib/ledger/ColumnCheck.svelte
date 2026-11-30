<script>
	// A column's checkbox, name and `no room` chip in the Columns menu and
	// the phone's Columns sheet, inside the row's label. Checking it shows
	// or hides the column in `layout` (a column layout store,
	// stores/columnLayoutStore.js). `touch` sizes it for a finger and dims a
	// hidden column's name.
	import { setShown } from "./columnLayout.js";

	/** The row, from columnTable.js columnMenuItems. */
	export let item;
	export let layout;
	export let touch = false;
</script>

<input
	type="checkbox"
	class="checkbox {touch ? 'h-5 w-5' : 'h-3.5 w-3.5'} rounded-none"
	checked={item.shown}
	disabled={item.required}
	on:change={(e) => layout.set(setShown($layout, item.key, e.currentTarget.checked, layout.columns))}
/>
<span class="flex-1 truncate {touch && !item.shown ? 'opacity-50' : ''}">{item.name}</span>
{#if item.noRoom}<span class="text-2xs text-warning-800 dark:text-warning-400">no room</span>{/if}
