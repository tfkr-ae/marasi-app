<script>
	// One section of the Overview: its heading, with room for a link at the end.
	export let title;
</script>

<section>
	<h2 class="mb-1.5 flex items-center text-3xs font-bold uppercase tracking-wider">
		<span class="text-dim-50">{title}</span>
		<span class="ml-auto"><slot name="end" /></span>
	</h2>
	<slot />
</section>
