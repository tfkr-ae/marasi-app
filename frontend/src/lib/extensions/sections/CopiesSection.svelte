<script>
	// The saved data removed copies of a library package left in the project.
	import { extensionLibrary } from "../../../stores/extensionLibraryStore.js";
	import SavedDataRow from "../SavedDataRow.svelte";
	import Section from "./Section.svelte";

	export let ext;
	$: copies = $extensionLibrary.copies.filter((copy) => copy.packageId === ext.packageId);
</script>

{#if copies.length}
	<Section title="Saved data">
		<ul class="divide-y divide-surface-500/20">
			{#each copies as copy (copy.id)}<SavedDataRow {copy} />{/each}
		</ul>
	</Section>
{/if}
