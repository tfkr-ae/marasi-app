<script>
	// A query result's matched_in as seven fixed lanes (matchedIn.js), lit in
	// the lane's colour where the row matched, so each source keeps its
	// column down the table. The tooltip names the sources.
	import { matchedInLabel } from "../ledgerQueryFields.js";
	import { LANES, lanesOf } from "./matchedIn.js";

	export let row;
	$: lanes = lanesOf(row);
</script>

<span class="ledger-lanes inline-flex shrink-0 items-center gap-[2px] pr-1.5" title={matchedInLabel(row.MatchedIn)} aria-label={matchedInLabel(row.MatchedIn)}>
	{#each LANES as lane, i (lane.key)}
		<span
			class="inline-block h-[11px] w-[5px] {lanes[i] ? '' : 'opacity-[0.14]'}"
			style="background: {lanes[i] ? lane.color : 'currentColor'}"
			aria-hidden="true"
		></span>
	{/each}
</span>
