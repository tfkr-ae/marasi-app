<script>
	// Self-contained Retests tab panel for findings (shared by desktop
	// RecordTexts and the phone's Retests tab in LogbookRecord). Lists retests
	// chronologically (#1, #2, …) with inline create, edit, delete, and
	// per-retest request linking & full-screen Expand.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Plus } from "lucide-svelte";
	import { sortRetests } from "../../stores/logbookStore.js";
	import { primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import RetestCard from "./RetestCard.svelte";
	import RetestForm from "./RetestForm.svelte";

	export let store;
	export let finding;
	export let width = 1200;

	let adding = false;
	let addSeq = 0;

	$: primary = primaryVariant($modeCurrent);
	$: retests = sortRetests(finding?.Retests ?? []);

	function startAdd() {
		addSeq += 1;
		adding = true;
	}
</script>

<div class="logbook-retests space-y-3 {$phoneWidth ? 'pb-20' : ''}" data-retests-section>
	{#if retests.length === 0 && !adding}
		<div class="logbook-text-empty flex items-center gap-3 border border-dashed border-surface-500/40 px-3 py-3">
			<p class="flex-1 text-xs text-dim-50">No retests yet</p>
			<button type="button" class="btn btn-sm gap-1 px-2.5 py-0.5 text-2xs {primary}" data-retest-add on:click={startAdd}>
				<Plus size={12} aria-hidden="true" />Add retest
			</button>
		</div>
	{:else}
		<div class="flex items-center gap-2">
			<span class="flex-1 text-2xs tabular-nums text-dim-60">
				{retests.length} {retests.length === 1 ? "retest" : "retests"}
			</span>
			{#if !adding}
				<button type="button" class="btn btn-sm gap-1 px-2.5 py-0.5 text-2xs {primary}" data-retest-add on:click={startAdd}>
					<Plus size={12} aria-hidden="true" />Retest
				</button>
			{/if}
		</div>

		{#if adding}
			<div class="border border-surface-500/30 bg-surface-50/80 p-3 dark:bg-surface-900/50" data-retest-create>
				<RetestForm {store} {finding} seq={addSeq} onDone={() => (adding = false)} onCancel={() => (adding = false)} />
			</div>
		{/if}

		{#each retests as retest, i (retest.ID)}
			<RetestCard {store} {finding} {retest} index={i + 1} {width} />
		{/each}
	{/if}
</div>
