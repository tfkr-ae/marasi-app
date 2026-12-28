<script>
	// Whether the extension's notifications show, in this project.
	import { getToastStore, SlideToggle } from "@skeletonlabs/skeleton";
	import { extensionNotifications } from "../../../stores/extensionNotificationsStore.js";
	import { toastRefusal } from "../extensionText.js";
	import Section from "./Section.svelte";

	export let ext;

	const toastStore = getToastStore();
	$: on = !$extensionNotifications.has(ext.id);
	let saving = false;

	async function toggle() {
		const muted = !$extensionNotifications.has(ext.id);
		saving = true;
		try {
			await extensionNotifications.setMuted(ext.id, muted);
		} catch (err) {
			toastRefusal(toastStore, muted ? "Not muted" : "Not unmuted", err);
		} finally {
			saving = false;
		}
	}
</script>

<Section title="Notifications">
	<div class="ext-notifications">
		<SlideToggle name="Show notifications" label="Show notifications" size="sm" active="bg-success-500" bind:checked={on} disabled={saving} on:change={toggle}>Show notifications</SlideToggle>
	</div>
</Section>

<style>
	/* Skeleton's toggle is an inline block, so its line box adds space under it. */
	.ext-notifications,
	.ext-notifications :global(.slide-toggle),
	.ext-notifications :global(.slide-toggle-label) {
		display: flex;
		align-items: center;
	}
</style>
