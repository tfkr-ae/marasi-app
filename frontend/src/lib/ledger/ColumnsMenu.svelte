<script>
	// The Ledger's Columns menu (the toolbar's Columns button, a header
	// right-click or ⌘K Columns…): a checkbox per column in the table's
	// order, Path always checked, `no room` beside a column hidden for room,
	// and Reset columns. It changes the desktop column layout.
	import { COLUMNS, setShown } from "./columnLayout.js";
	import { columnMenuItems } from "./columnTable.js";
	import { desktopColumnLayout } from "../../stores/columnLayoutStore.js";

	/** The columns hidden for room (`fit`'s `squeezed`), from the table. */
	export let squeezed = [];

	$: items = columnMenuItems($desktopColumnLayout, squeezed, COLUMNS);
</script>

<div id="ledgerColumnsMenu" class="py-1 text-xs" role="group" aria-label="Columns">
	{#each items as item (item.key)}
		<label
			class="ledger-columns-row flex items-center gap-2 px-3 py-1.5 {item.required
				? 'opacity-60'
				: 'cursor-pointer hover:bg-surface-200-700-token'}"
			data-col={item.key}
		>
			<input
				type="checkbox"
				class="checkbox h-3.5 w-3.5 rounded-none"
				checked={item.shown}
				disabled={item.required}
				on:change={(e) => desktopColumnLayout.set(setShown($desktopColumnLayout, item.key, e.currentTarget.checked))}
			/>
			<span class="flex-1">{item.name}</span>
			{#if item.noRoom}<span class="text-2xs text-warning-800 dark:text-warning-400">no room</span>{/if}
		</label>
	{/each}
	<button
		id="ledgerColumnsReset"
		type="button"
		class="mt-1 block w-full border-t border-surface-300-600-token px-3 py-2 text-left hover:bg-surface-200-700-token"
		on:click={() => desktopColumnLayout.reset()}>Reset columns</button
	>
</div>
