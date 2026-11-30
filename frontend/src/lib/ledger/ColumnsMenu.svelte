<script>
	// The Ledger's Columns menu (the toolbar's Columns button and ⌘K
	// Columns…, or at the pointer on a header right-click): a checkbox per
	// column in the table's order, Path always checked, `no room` beside a
	// column hidden for room, and Reset columns. It changes the desktop
	// column layout.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import ColumnCheck from "./ColumnCheck.svelte";
	import { columnMenuItems } from "./columnTable.js";
	import { desktopColumnLayout } from "../../stores/columnLayoutStore.js";
	import { neutralButton } from "../launchpad/format.js";

	/** The columns hidden for room (`fit`'s `squeezed`), from the table. */
	export let squeezed = [];

	$: items = columnMenuItems($desktopColumnLayout, squeezed, desktopColumnLayout.columns);
</script>

<div id="ledgerColumnsMenu" class="py-1 text-xs" role="group" aria-label="Columns">
	{#each items as item (item.key)}
		<label
			class="ledger-columns-row flex items-center gap-2 px-3 py-1.5 {item.required
				? 'opacity-60'
				: 'cursor-pointer hover:bg-surface-200-700-token'}"
			data-col={item.key}
		>
			<ColumnCheck {item} layout={desktopColumnLayout} />
		</label>
	{/each}
	<div class="px-3 pb-1 pt-2">
		<button
			id="ledgerColumnsReset"
			type="button"
			class="{neutralButton($modeCurrent)} w-full"
			on:click={() => desktopColumnLayout.reset()}>Reset columns</button
		>
	</div>
</div>
