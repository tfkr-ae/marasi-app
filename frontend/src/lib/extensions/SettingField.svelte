<script context="module">
	// The page's form stays behind the prompt's, so a key alone isn't an id.
	let fields = 0;
</script>

<script>
	// One setting: the field for its type, and for a value that differs from
	// its default, that default and a way back to it.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { RotateCcw } from "lucide-svelte";
	import { neutralVariant } from "../launchpad/format.js";
	import FieldRow from "./FieldRow.svelte";
	import SaveSwitch from "./SaveSwitch.svelte";
	import { numberOf, valueText } from "./settings.js";

	export let setting;
	export let value;
	/** Whether a value that isn't the default is one to check. */
	export let review = false;
	/**
	 * For library global settings: true when explicitly overridden globally,
	 * false when inheriting the package default, or null for project settings.
	 */
	export let overridden = null;
	export let onChange;
	/** Optional per-key reset handler (used for library settings DELETE .../settings/{key}). */
	export let onReset = null;

	const id = `extension-setting-${++fields}`;
	$: libraryMode = overridden !== null;
	$: isDefault = value === setting.default;
	$: canReset = libraryMode ? overridden : !isDefault;
	let resetting = false;

	async function reset() {
		if (resetting || !canReset) return;
		resetting = true;
		try {
			await (onReset ? onReset() : onChange(setting.default));
		} finally {
			resetting = false;
		}
	}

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
</script>

<FieldRow id={setting.type === "boolean" ? undefined : id} label={setting.label}>
	{#if setting.type === "boolean"}
		<SaveSwitch label={setting.label} {value} {onChange} />
	{:else if setting.type === "choice"}
		<select {id} name={setting.key} class="select field-focus h-8 min-w-0 flex-1 py-1 text-xs" use:shows={value} on:change={change}>
			{#each setting.choices as choice (choice)}<option value={choice}>{choice}</option>{/each}
		</select>
	{:else if setting.type === "number"}
		<!-- As wide as its number, with room for the padding and the arrows. -->
		<input {id} name={setting.key} type="number" step="any" min={setting.min} max={setting.max} class="input field-focus h-8 min-w-[6rem] max-w-full py-1 text-xs" style="width: calc({String(value).length}ch + 3rem)" autocomplete="off" use:shows={value} on:change={change} />
	{:else}
		<input {id} name={setting.key} type="text" class="input field-focus h-8 min-w-0 flex-1 py-1 text-xs" autocomplete="off" autocapitalize="off" spellcheck="false" use:shows={value} on:change={change} />
	{/if}
	{#if libraryMode || !isDefault}
		<button
			type="button"
			class="btn btn-sm h-8 w-8 flex-none px-0 {neutralVariant($modeCurrent)}"
			title={libraryMode ? "Reset to package default" : "Reset to default"}
			aria-label={libraryMode ? `Reset ${setting.label} to package default` : `Reset ${setting.label}`}
			data-testid="setting-reset-{setting.key}"
			disabled={!canReset || resetting}
			on:click={reset}><RotateCcw size={13} aria-hidden="true" /></button
		>
	{/if}
	<svelte:fragment slot="note">
		{#if libraryMode}
			<div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
				{#if overridden}
					<span
						class="inline-flex items-center bg-primary-500/15 px-1.5 py-0.5 text-3xs font-semibold text-primary-700 dark:bg-primary-500/20 dark:text-primary-300"
						data-testid="setting-source"
						data-setting-source="override">Global override</span
					>
					{#if !isDefault}
						<span class="text-dim-60" data-testid="setting-default">Default: {valueText(setting.default)}</span>
					{/if}
				{:else}
					<span
						class="inline-flex items-center bg-surface-500/15 px-1.5 py-0.5 text-3xs font-medium text-dim-70"
						data-testid="setting-source"
						data-setting-source="default">Package default</span
					>
				{/if}
			</div>
		{:else if !isDefault}<span class={review ? "font-semibold text-warning-800 dark:text-warning-400" : "text-dim-60"} data-testid="setting-default">Default: {valueText(setting.default)}</span>{/if}
	</svelte:fragment>
</FieldRow>
