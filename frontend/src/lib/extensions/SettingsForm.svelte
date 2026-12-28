<script>
	// The form for an extension's settings, on its page and in the approval
	// prompt: it draws the settings `declared` at `values`, and hands each
	// change to `onChange(key, value)`. It keeps no value of its own.
	import SettingField from "./SettingField.svelte";

	/** From declaredSettings (settings.js). */
	export let declared;
	/** Every setting's value, by key. */
	export let values;
	/** The values that came with the project, to review: one still in place is marked. */
	export let saved = null;
	/** May return a promise; the field shows `values` again once it settles. */
	export let onChange;
</script>

<div class="space-y-3 text-xs" data-testid="extension-settings">
	{#each declared as setting (setting.key)}
		<SettingField {setting} value={values[setting.key]} review={saved !== null && saved[setting.key] === values[setting.key]} onChange={(value) => onChange(setting.key, value)} />
	{/each}
</div>
