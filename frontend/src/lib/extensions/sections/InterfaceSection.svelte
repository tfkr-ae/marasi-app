<script>
	// Whether the selected extension's interface starts with the project on
	// this device, for one that asks to: by its approval here, or this switch.
	import { selectedAgreed } from "../../../stores/interfaceApprovalsStore.js";
	import { interfacesAllowed } from "../../../stores/interfacesAllowedStore.js";
	import { interfaceStarts } from "../../../stores/interfaceStartsStore.js";
	import { openableInterface } from "../interface/manifest.js";
	import SaveSwitch from "../SaveSwitch.svelte";
	import Section from "./Section.svelte";

	export let ext;

	$: ({ on, off } = $interfaceStarts);
</script>

{#if $interfacesAllowed && openableInterface(ext.manifest)?.background}
	<Section title="Interface">
		<SaveSwitch
			label="Start with the project"
			labelled
			value={!off.includes(ext.packageId) && ($selectedAgreed || on.includes(ext.packageId))}
			onChange={(next) => interfaceStarts.turn(ext.packageId, next)}
			refused={(next) => (next ? "Not turned on" : "Not turned off")}
		/>
	</Section>
{/if}
