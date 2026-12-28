<script>
	// What both prompts that approve an interface say of it, in a section of
	// its own: nothing when there is nothing to say.
	import { STARTS_WITH_PROJECT } from "./extensionText.js";
	import Section from "./sections/Section.svelte";

	/** From interfaceOf, or extensionInterfaces. */
	export let entry;
	/** What to say first, or "". */
	export let first = "";

	$: facts = [first, entry.title === entry.label ? "" : `Shows as ${entry.label}`, entry.background ? STARTS_WITH_PROJECT : ""].filter(Boolean);
</script>

{#if facts.length}
	<Section level={3} title="Interface">
		<ul class="space-y-1 text-xs">
			{#each facts as fact (fact)}<li class="break-words">{fact}</li>{/each}
		</ul>
	</Section>
{/if}
