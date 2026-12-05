<script>
	// Above the table while the results carry matched_in: how many results
	// matched in each lane (matchedIn.js), doubling as the lanes' legend.
	// Picking lanes marks the loaded rows that matched in them and dims the
	// rest ("pick"). The counts are Marasi's over the whole results (`whole`,
	// from GET /traffic/count), dimmed while its search index is behind;
	// from a Marasi without them, the loaded rows' ("first N").
	import { createEventDispatcher } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import { LANES, facetCounts } from "./matchedIn.js";

	export let rows = [];
	/** The picked lanes (indexes into LANES). */
	export let picked = new Set();
	/** How many results the query has, or null while uncounted. */
	export let total = null;
	/** Marasi's per-lane counts over the whole results ([{ Count, Capped }]), or null. */
	export let whole = null;
	/** False while Marasi's search index is behind, so the counts may still grow. */
	export let indexComplete = true;

	const dispatch = createEventDispatcher();
	$: shown = facetCounts(rows, whole);
	$: partial = !shown.exact && total != null && total > shown.matched;
	$: provisional = shown.exact && !indexComplete;
</script>

<div
	class="ledger-facets flex flex-none items-center gap-1 border-b border-surface-300-600-token bg-surface-50 px-2 py-1 font-sans text-2xs dark:bg-surface-900 flex-wrap"
	role="toolbar"
	aria-label="Matched in"
>
	<span class="shrink-0 whitespace-nowrap px-1 opacity-60"
		>Matched in{#if partial}&nbsp;· first {shown.matched.toLocaleString()}{/if}</span
	>
	{#each LANES as lane, i (lane.key)}
		{@const on = picked.has(i)}
		<button
			type="button"
			class="ledger-facet btn btn-sm shrink-0 gap-1.5 whitespace-nowrap px-2 py-0.5 text-2xs {on ? primaryVariant($modeCurrent) : ''}"
			aria-pressed={on}
			disabled={!shown.counts[i]}
			on:click={() => dispatch("pick", i)}
			><span class="inline-block h-[10px] w-[5px]" style="background: {lane.color}" aria-hidden="true"></span>{lane.label}<span
				class="tabular-nums {provisional ? 'opacity-30' : 'opacity-60'}"
				title={provisional ? "Still indexing" : undefined}>{shown.counts[i].toLocaleString()}{shown.capped[i] ? "+" : ""}</span
			></button
		>
	{/each}
	{#if picked.size}
		<button type="button" class="btn btn-sm shrink-0 px-2 py-0.5 text-2xs opacity-70 hover:opacity-100" on:click={() => dispatch("clear")}
			>Show all</button
		>
	{/if}
</div>
