<script>
	// The extension's settings and API keys. A change is saved at once, and
	// the running extension reads it from then on.
	import { getToastStore } from "@skeletonlabs/skeleton";
	import { extensionsStore } from "../../../stores/extensionsStore.js";
	import { toastRefusal } from "../extensionText.js";
	import KeyField from "../KeyField.svelte";
	import { declaredKeys, declaredSettings } from "../settings.js";
	import SettingsForm from "../SettingsForm.svelte";
	import Section from "./Section.svelte";

	export let ext;

	const toastStore = getToastStore();
	$: declared = declaredSettings(ext);
	$: keys = declaredKeys(ext);
	$: read = ext.settings !== undefined;
	// What is typed of each API key, until it is saved.
	let typed = {};

	const save = (key, value) => extensionsStore.saveSetting(ext.id, key, value).catch((err) => toastRefusal(toastStore, "Not saved", err));

	async function saveKey(key) {
		const value = typed[key];
		try {
			await extensionsStore.saveKey(ext.id, key, value);
			if (typed[key] === value) typed[key] = "";
		} catch (err) {
			toastRefusal(toastStore, "Not saved", err);
		}
	}
</script>

<Section title="Settings">
	{#if declared.length}<SettingsForm {declared} values={ext.settings} onChange={save} />{/if}
	{#if keys.length}
		<div class="space-y-3 text-xs {declared.length ? 'mt-3' : ''}">
			{#each keys as spec (spec.key)}
				<KeyField {spec} saved={ext.savedKeys?.includes(spec.key) ?? null} bind:value={typed[spec.key]} onEnter={() => saveKey(spec.key)} />
			{/each}
		</div>
	{/if}
	{#if read && !declared.length && !keys.length}
		<!-- A package Marasi can't read declares none, whatever it has. -->
		<p class="text-dim-60">{ext.status === "error" && !ext.manifest ? "Unknown" : "No settings"}</p>
	{/if}
</Section>
