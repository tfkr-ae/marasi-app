<script>
	// Above the table while the results carry matched_in: how many loaded
	// results matched in each lane (matchedIn.js), doubling as the lanes'
	// legend. Picking lanes marks the rows that matched in them and dims the
	// rest ("pick"); Marasi sends matched_in per page, so the counts cover
	// the loaded rows, and say so when the results run past them.
	import { createEventDispatcher } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import { LANES, laneCounts } from "./matchedIn.js";

	export let rows = [];
	/** The picked lanes (indexes into LANES). */
	export let picked = new Set();
	/** How many results the query has, or null while uncounted. */
	export let total = null;

	const dispatch = createEventDispatcher();
	$: ({ counts, matched } = laneCounts(rows));
	$: partial = total != null && total > matched;
</script>

<div
	class="ledger-facets flex flex-none items-center gap-1 border-b border-surface-300-600-token bg-surface-50 px-2 py-1 font-sans text-2xs dark:bg-surface-900 flex-wrap"
	role="toolbar"
	aria-label="Matched in"
>
	<span class="shrink-0 whitespace-nowrap px-1 opacity-60"
		>Matched in{#if partial}&nbsp;· first {matched.toLocaleString()}{/if}</span
	>
	{#each LANES as lane, i (lane.key)}
		{@const on = picked.has(i)}
		<button
			type="button"
			class="ledger-facet btn btn-sm shrink-0 gap-1.5 whitespace-nowrap px-2 py-0.5 text-2xs {on ? primaryVariant($modeCurrent) : ''}"
			aria-pressed={on}
			disabled={!counts[i]}
			on:click={() => dispatch("pick", i)}
			><span class="inline-block h-[10px] w-[5px]" style="background: {lane.color}" aria-hidden="true"></span>{lane.label}<span
				class="tabular-nums opacity-60">{counts[i].toLocaleString()}</span
			></button
		>
	{/each}
	{#if picked.size}
		<button type="button" class="btn btn-sm shrink-0 px-2 py-0.5 text-2xs opacity-70 hover:opacity-100" on:click={() => dispatch("clear")}
			>Show all</button
		>
	{/if}
</div>
