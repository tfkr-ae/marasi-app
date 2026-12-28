<script>
	// Whether a library package goes into every new project.
	import { getToastStore, SlideToggle } from "@skeletonlabs/skeleton";
	import { extensionLibrary } from "../../../stores/extensionLibraryStore.js";
	import { toastRefusal } from "../extensionText.js";
	import Section from "./Section.svelte";

	export let ext;

	const toastStore = getToastStore();
	$: on = ext.autoInclude;
	let saving = false;

	async function toggle() {
		saving = true;
		try {
			await extensionLibrary.setAutoInclude(ext.packageId, !ext.autoInclude);
		} catch (err) {
			toastRefusal(toastStore, "Not changed", err);
		} finally {
			saving = false;
			// The switch moved with the click; it shows what Marasi has.
			on = ext.autoInclude;
		}
	}
</script>

<Section title="New projects">
	<SlideToggle name="auto-include" size="sm" active="bg-success-500" bind:checked={on} disabled={saving} on:change={toggle}>
		<span class="text-xs">Add to new projects</span>
	</SlideToggle>
</Section>
