<script context="module">
	// The page's form stays behind the prompt's, so a key alone isn't an id.
	let fields = 0;
</script>

<script>
	// One setting: the field for its type, and for a value that differs from
	// its default, that default and a way back to it.
	import { SlideToggle } from "@skeletonlabs/skeleton";
	import { RotateCcw } from "lucide-svelte";
	import FieldRow from "./FieldRow.svelte";
	import { numberOf, valueText } from "./settings.js";

	export let setting;
	export let value;
	/** Whether a value that isn't the default is one to check. */
	export let review = false;
	export let onChange;

	const id = `extension-setting-${++fields}`;
	$: isDefault = value === setting.default;
	$: on = value;

	// Shows the value, and again only when it changes. A `value` attribute
	// would also be set when `setting` is read again, over what is being typed.
	function shows(field, shown) {
		const update = (next) => (field.value = next);
		update(shown);
		return { update };
	}

	// Hands over what the field holds. It then shows the value there is, in
	// case the change was refused, unless more was typed meanwhile.
	async function change({ currentTarget: field }) {
		const next = setting.type === "number" ? numberOf(setting, field.value, value) : field.value;
		field.value = next;
		const sent = field.value;
		if (next !== value) await onChange(next);
		if (field.value === sent) field.value = value;
	}
	async function toggle() {
		await onChange(!value);
		on = value;
	}
</script>

<FieldRow id={setting.type === "boolean" ? undefined : id} label={setting.label}>
	{#if setting.type === "boolean"}
		<span class="field-toggle"><SlideToggle name={id} label={setting.label} size="sm" active="bg-success-500" bind:checked={on} on:change={toggle} /></span>
	{:else if setting.type === "choice"}
		<select {id} class="select h-8 min-w-0 flex-1 py-1 text-xs" use:shows={value} on:change={change}>
			{#each setting.choices as choice (choice)}<option value={choice}>{choice}</option>{/each}
		</select>
	{:else if setting.type === "number"}
		<input {id} type="number" step="any" min={setting.min} max={setting.max} class="input h-8 w-24 py-1 text-xs" use:shows={value} on:change={change} />
	{:else}
		<input {id} type="text" class="input h-8 min-w-0 flex-1 py-1 text-xs" autocomplete="off" autocapitalize="off" spellcheck="false" use:shows={value} on:change={change} />
	{/if}
	{#if !isDefault}
		<button
			type="button"
			class="btn btn-sm h-8 w-8 flex-none px-0 opacity-70 hover:opacity-100"
			title="Reset to default"
			aria-label="Reset {setting.label}"
			on:click={() => onChange(setting.default)}><RotateCcw size={13} aria-hidden="true" /></button
		>
	{/if}
	<svelte:fragment slot="note">
		{#if !isDefault}<span class={review ? "font-semibold text-warning-800 dark:text-warning-400" : "opacity-60"} data-testid="setting-default">Default: {valueText(setting.default)}</span>{/if}
	</svelte:fragment>
</FieldRow>

<style>
	/* Skeleton's toggle is an inline block, so its line box pushes it off centre. */
	.field-toggle,
	.field-toggle :global(.slide-toggle),
	.field-toggle :global(.slide-toggle-label) {
		display: flex;
		flex: none;
		align-items: center;
	}
</style>
