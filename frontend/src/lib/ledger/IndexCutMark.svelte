<script>
	// Marks a body that search reads only in part: Marasi indexes the first
	// 256 KB of a body's text (indexCutLabel in table.js). Nothing when
	// `label` is "".
	import { SearchSlash } from "lucide-svelte";

	/** The tooltip, from indexCutLabel; "" for a body search reads whole. */
	export let label = "";
	export let size = 10;
</script>

{#if label}
	<span class="ledger-index-cut inline-flex flex-none items-center opacity-60" title={label} aria-label={label} role="img"
		><SearchSlash {size} /></span
	>
{/if}
