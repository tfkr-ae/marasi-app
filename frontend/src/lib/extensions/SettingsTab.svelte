<script context="module">
	import InterfaceSection from "./sections/InterfaceSection.svelte";
	import NotificationsSection from "./sections/NotificationsSection.svelte";
	import SettingsSection from "./sections/SettingsSection.svelte";

	/** What the Overview shows beside the rest, and a phone in the Settings tab. */
	export const SETTINGS_SECTIONS = [SettingsSection, InterfaceSection, NotificationsSection];
</script>

<script>
	// The settings and notifications on a phone, whose Overview has no room for them.
	export let ext;
</script>

<div class="h-full space-y-6 overflow-auto p-4 text-xs" data-testid="extension-settings-tab">
	{#each SETTINGS_SECTIONS as section}<svelte:component this={section} {ext} />{/each}
</div>
