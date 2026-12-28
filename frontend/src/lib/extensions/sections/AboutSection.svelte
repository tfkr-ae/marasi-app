<script>
	// What the extension says about itself. A phone's header has no room for
	// its package, so it is here.
	import { phoneWidth } from "../../platform.js";
	import Section from "./Section.svelte";

	export let ext;
</script>

<Section title="About">
	<p class="break-words">{ext.description || "No description"}</p>
	{#if ext.author}<p class="mt-1 break-words text-2xs text-dim-60">By {ext.author}</p>{/if}
	{#if $phoneWidth}<p class="mt-1 break-all font-mono text-2xs text-dim-60">{ext.packageId}</p>{/if}
</Section>
