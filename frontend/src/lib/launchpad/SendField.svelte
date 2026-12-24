<script>
	// One text field of the Launchpad's send settings, in the Target strip
	// and in the phone's Target pane.
	export let value = "";
	/** (text) => what the field keeps: nothing, or other text (a URL taken apart). */
	export let onInput = () => {};
	export let label;
	export let placeholder = "";
	export let title = undefined;
	export let invalid = false;
	let extra = "";
	export { extra as class };

	let field;
	/** Focuses the field and selects its text, scrolling nothing. */
	export function focus() {
		field?.focus({ preventScroll: true });
		field?.select();
	}
	// Written back by hand: a URL that leaves the kept text as it was
	// changes no prop, so Svelte wouldn't.
	function typed() {
		const kept = onInput(field.value);
		if (typeof kept === "string" && kept !== field.value) field.value = kept;
	}
</script>

<input
	bind:this={field}
	class="min-w-0 font-mono text-xs {extra}"
	{placeholder}
	{title}
	aria-label={label}
	aria-invalid={invalid}
	spellcheck="false"
	autocomplete="off"
	autocapitalize="off"
	{value}
	on:input={typed}
/>
