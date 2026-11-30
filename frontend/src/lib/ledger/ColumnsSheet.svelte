<script>
	// The phone's Columns sheet (the toolbar's Columns button, ⌘K Columns…),
	// registered as the "LedgerColumns" modal (routes/+layout.svelte), so a
	// phone draws it as a sheet. A checkbox and a drag handle per column, in
	// the table's order, Path always checked, `no room` beside a column
	// hidden for room, and Reset and Reset widths. It changes the phone's
	// column layout. `meta.squeezed` is a store of the columns hidden for
	// room (`fit`'s `squeezed`, from the table).
	import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { GripVertical, X } from "lucide-svelte";
	import { readable } from "svelte/store";
	import { PHONE_COLUMNS, move, resetWidths, setShown } from "./columnLayout.js";
	import { columnMenuItems, dropSpot } from "./columnTable.js";
	import { phoneColumnLayout } from "../../stores/columnLayoutStore.js";
	import { primaryVariant } from "../launchpad/format.js";

	const modalStore = getModalStore();
	const squeezed = $modalStore[0]?.meta?.squeezed ?? readable([]);

	// While a handle drags, the order it shows; committed on release.
	let dragOrder = null;
	let dragKey = null;
	let list;
	$: layout = dragOrder ? { ...$phoneColumnLayout, order: dragOrder } : $phoneColumnLayout;
	$: items = columnMenuItems(layout, $squeezed, PHONE_COLUMNS);

	function grab(event, key) {
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		dragKey = key;
		dragOrder = [...$phoneColumnLayout.order];
	}
	// The rows stand in for header cells: dropSpot's left and right are their top and bottom.
	function drag(event) {
		if (!dragKey) return;
		const rows = [...list.querySelectorAll("[data-col]")]
			.filter((el) => el.dataset.col !== dragKey)
			.map((el) => {
				const box = el.getBoundingClientRect();
				return { key: el.dataset.col, left: box.top, right: box.bottom };
			});
		const next = move(dragOrder, dragKey, dropSpot(rows, event.clientY).before);
		if (next.join() !== dragOrder.join()) dragOrder = next;
	}
	function drop() {
		if (dragOrder && dragOrder.join() !== $phoneColumnLayout.order.join())
			phoneColumnLayout.set({ ...$phoneColumnLayout, order: dragOrder });
		dragKey = null;
		dragOrder = null;
	}
</script>

{#if $modalStore[0]}
	<div
		id="ledgerColumnsSheet"
		class="card flex w-[24rem] max-w-full flex-col rounded-none bg-surface-50-800-token text-sm shadow-xl text-surface-900-50-token"
		role="dialog"
		aria-label="Columns"
	>
		<header class="flex items-center gap-3 border-b border-surface-300 px-4 py-3 dark:border-surface-600">
			<h2 class="flex-1 text-base font-bold">Columns</h2>
			<button id="ledgerColumnsReset" type="button" class="text-xs opacity-70" on:click={() => phoneColumnLayout.reset()}
				>Reset</button
			>
			<button type="button" aria-label="Close" on:click={modalStore.close}><X size={16} /></button>
		</header>
		<ul bind:this={list} class="no-select min-h-0 flex-1 overflow-y-auto overscroll-contain">
			{#each items as item (item.key)}
				<li
					class="ledger-columns-row flex min-h-12 items-center gap-3 border-b border-surface-300/50 pl-4 pr-1 dark:border-surface-700/60 {dragKey ===
					item.key
						? 'bg-primary-500/15'
						: ''}"
					data-col={item.key}
				>
					<label class="flex min-w-0 flex-1 items-center gap-3 self-stretch {item.required ? 'opacity-60' : ''}">
						<input
							type="checkbox"
							class="checkbox h-5 w-5 rounded-none"
							checked={item.shown}
							disabled={item.required}
							on:change={(e) =>
								phoneColumnLayout.set(setShown($phoneColumnLayout, item.key, e.currentTarget.checked, PHONE_COLUMNS))}
						/>
						<span class="flex-1 truncate {item.shown ? '' : 'opacity-50'}">{item.name}</span>
						{#if item.noRoom}<span class="text-2xs text-warning-800 dark:text-warning-400">no room</span>{/if}
					</label>
					<span
						class="flex h-12 w-10 flex-none cursor-grab items-center justify-center opacity-60"
						style="touch-action: none"
						role="button"
						tabindex="-1"
						aria-label="Drag to reorder {item.name}"
						on:pointerdown={(e) => grab(e, item.key)}
						on:pointermove={drag}
						on:pointerup={drop}
						on:pointercancel={drop}><GripVertical size={18} /></span
					>
				</li>
			{/each}
		</ul>
		<div class="p-4">
			<button
				id="ledgerColumnsResetWidths"
				type="button"
				class="btn {primaryVariant($modeCurrent)} flex w-full rounded-none text-sm"
				on:click={() => phoneColumnLayout.set(resetWidths($phoneColumnLayout))}>Reset widths</button
			>
		</div>
	</div>
{/if}
