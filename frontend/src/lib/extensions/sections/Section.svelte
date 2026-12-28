<script>
	// One section of the Overview or the prompt: its heading, with room for a link at the end.
	export let title;
	/** The heading's level: 3 in a dialog, whose title is an h2. */
	export let level = 2;
</script>

<section>
	<div class="mb-1.5 flex items-center text-3xs font-bold uppercase tracking-wider">
		<svelte:element this={`h${level}`} class="text-dim-50">{title}</svelte:element>
		<span class="ml-auto"><slot name="end" /></span>
	</div>
	<slot />
</section>
