<script>
	// What removed copies of a library package left in the project.
	import { extensionLibrary } from "../../../stores/extensionLibraryStore.js";
	import KeptRow from "../KeptRow.svelte";
	import Section from "./Section.svelte";

	export let ext;
	$: kept = $extensionLibrary.kept.filter((copy) => copy.packageId === ext.packageId);
</script>

{#if kept.length}
	<Section title="Saved in this project">
		<ul class="divide-y divide-surface-500/20">
			{#each kept as copy (copy.id)}<KeptRow {copy} />{/each}
		</ul>
	</Section>
{/if}
