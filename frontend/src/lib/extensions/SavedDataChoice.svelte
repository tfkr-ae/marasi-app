<script>
	// Restore saved data or Start fresh, for a package whose removed copies
	// (`copies`, newest first) left saved data in the project. `restore` is the id of
	// the copy to restore, or null to start fresh.
	import { savedText } from "./extensionText.js";
	import { copyDay } from "./savedData.js";
	import Section from "./sections/Section.svelte";

	export let copies;
	export let restore;
	export let onChoose;
	export let disabled = false;

	$: one = copies.length === 1;
</script>

<Section level={3} title={one ? `Saved data from ${copyDay(copies[0].updatedAt)}` : "Saved data"}>
	{#if one}<p class="mb-2 text-xs">{savedText(copies[0].saved)}</p>{/if}
	<div class="space-y-1 text-xs" role="radiogroup" aria-label="Saved data">
		{#each copies as copy (copy.id)}
			<label class="flex items-center gap-2 py-1">
				<input type="radio" class="radio flex-none" name="restore" checked={restore === copy.id} on:change={() => onChoose(copy.id)} {disabled} />
				<span class="flex-none">{one ? "Restore saved data" : `Restore ${copyDay(copy.updatedAt, { time: true })}`}</span>
				{#if !one}<span class="min-w-0 text-dim-60">{savedText(copy.saved)}</span>{/if}
			</label>
		{/each}
		<label class="flex items-center gap-2 py-1">
			<input type="radio" class="radio flex-none" name="restore" checked={restore === null} on:change={() => onChoose(null)} {disabled} />
			<span class="flex-none">Start fresh</span>
			<span class="text-dim-60">Old data is kept</span>
		</label>
	</div>
</Section>
