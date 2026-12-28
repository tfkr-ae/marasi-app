<script context="module">
	let fields = 0;
</script>

<script>
	// One API key. It holds only what is typed: a saved key is never read, so
	// it shows only that there is one.
	import FieldRow from "./FieldRow.svelte";

	/** The declared key, from declaredKeys or missingKeys (settings.js). */
	export let spec;
	/** Whether it is saved; null while that isn't known. */
	export let saved = false;
	export let value = "";
	/** Called when the field is left with something typed. */
	export let onEnter = () => {};
	/** Called with what is typed, as it is typed. */
	export let onInput = () => {};

	const id = `extension-key-${++fields}`;
</script>

<FieldRow {id} label={spec.label}>
	<input
		{id}
		name={spec.key}
		type="password"
		class="input field-focus h-8 min-w-0 flex-1 py-1 text-xs"
		placeholder={saved === null ? "" : saved ? "Saved" : "Not set"}
		autocomplete="off"
		data-missing-key={saved === false ? spec.key : undefined}
		bind:value
		on:input={() => onInput(value)}
		on:change={() => value && onEnter()}
	/>
	<svelte:fragment slot="note"><span class="text-dim-60">Not saved in the project</span></svelte:fragment>
</FieldRow>
