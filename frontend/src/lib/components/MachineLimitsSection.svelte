<script>
	// Settings → Limits: the instance machine's size and storage limits. Each
	// saves when its field changes and takes effect at once.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { onMount } from "svelte";
	import { machineSettingsStore } from "../../stores/machineSettingsStore.js";
	import { neutralVariant } from "../launchpad/format.js";
	import { LIMIT_GROUPS, limitAt, limitField, limitText, parseLimit } from "../machineLimits.js";
	import { isSuperseded, serviceErrorMessage } from "../service/errors.js";

	$: neutral = neutralVariant($modeCurrent);
	$: settings = $machineSettingsStore.settings;

	// What is typed and not saved, and why it wasn't, by limit key. A field
	// with no draft follows the store, so another client's change shows.
	let drafts = {};
	let errors = {};
	let saving = {};

	onMount(() => {
		machineSettingsStore.open();
		return machineSettingsStore.close;
	});

	// Another connection's limits: what was typed was for the last one.
	$: if (!settings) {
		drafts = {};
		errors = {};
	}

	function discard(key) {
		delete drafts[key];
		delete errors[key];
		drafts = drafts;
		errors = errors;
	}

	async function save(limit, value) {
		const { key } = limit;
		if (saving[key]) return;
		saving = { ...saving, [key]: true };
		try {
			await machineSettingsStore.save(key, value);
			discard(key);
		} catch (err) {
			if (!isSuperseded(err)) errors = { ...errors, [key]: serviceErrorMessage(err, "Couldn't save") };
		} finally {
			saving = { ...saving, [key]: false };
		}
	}

	function commit(limit) {
		const { key } = limit;
		if (drafts[key] === undefined) return;
		const { value, error } = parseLimit(limit, drafts[key]);
		if (error) errors = { ...errors, [key]: error };
		else if (value === limitAt(settings.configured, key) || value === limitAt(settings.effective, key)) discard(key);
		else save(limit, value);
	}

	// Not every web view sends change on Enter; a second commit does nothing.
	function onKey(event, limit) {
		if (event.key === "Enter") commit(limit);
		else if (event.key === "Escape") discard(limit.key);
	}
</script>

<h3 class="text-sm font-bold">Limits</h3>
<p class="text-xs opacity-70">For every project on this Marasi machine. Changes apply at once.</p>

{#if settings}
	{#each LIMIT_GROUPS as group (group.name)}
		<h4 class="mt-4 text-sm font-bold">{group.name}</h4>
		{#each group.limits as limit (limit.key)}
			{@const id = `limit-${limit.key}`}
			{@const defaultText = limitText(limit, limitAt(settings.defaults, limit.key))}
			{@const overridden = limitAt(settings.configured, limit.key) !== 0}
			<div
				class="settings-row flex items-center justify-between gap-8 border-b border-surface-300 py-3 dark:border-surface-600"
				data-limit={limit.key}
			>
				<div>
					<label for={id}>{limit.name}</label>
					<p class="text-xs opacity-70" id="{id}-hint">{limit.hint}</p>
					{#if errors[limit.key]}
						<p class="text-xs text-error-500" id="{id}-error" role="alert">{errors[limit.key]}</p>
					{:else if overridden}
						<p class="text-xs opacity-70">Default: {defaultText}</p>
					{/if}
				</div>
				<div class="settings-control flex w-80 shrink-0 items-center gap-2">
					<div class="flex min-w-0 flex-1 items-center gap-2">
						<input
							{id}
							class="input h-8 min-w-0 flex-1 py-1 text-sm"
							type="text"
							inputmode={limit.count ? "numeric" : "decimal"}
							autocomplete="off"
							placeholder={limitField(limit, limitAt(settings.defaults, limit.key)) || defaultText}
							aria-describedby="{id}-hint{errors[limit.key] ? ` ${id}-error` : ''}"
							aria-invalid={errors[limit.key] ? "true" : undefined}
							readonly={saving[limit.key]}
							value={drafts[limit.key] ?? limitField(limit, limitAt(settings.effective, limit.key))}
							on:input={(event) => (drafts = { ...drafts, [limit.key]: event.currentTarget.value })}
							on:change={() => commit(limit)}
							on:keydown={(event) => onKey(event, limit)}
						/>
						<span class="w-6 shrink-0 text-xs opacity-70">{limit.count ? "" : "MB"}</span>
					</div>
					{#if overridden}
						<button
							type="button"
							class="btn btn-sm h-8 shrink-0 {neutral}"
							disabled={saving[limit.key]}
							aria-label="Reset {limit.name} to {defaultText}"
							on:click={() => save(limit, 0)}>Reset</button
						>
					{/if}
				</div>
			</div>
		{/each}
	{/each}
{:else if $machineSettingsStore.status === "loading"}
	<p class="mt-4 text-xs opacity-60" role="status">Loading…</p>
{:else if $machineSettingsStore.status === "unsupported"}
	<p class="mt-4 text-xs opacity-70" data-testid="limits-unsupported">Update Marasi to change its limits.</p>
{:else}
	<div class="mt-4 flex items-center gap-3 text-xs" role="alert">
		<p class="opacity-70">Couldn't read the limits.</p>
		<button type="button" class="btn btn-sm {neutral}" on:click={machineSettingsStore.load}>Retry</button>
	</div>
{/if}
