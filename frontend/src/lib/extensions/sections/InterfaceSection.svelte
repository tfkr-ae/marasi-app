<script>
	// Whether the extension's interface starts with the project on this
	// device, for one that asks to.
	import { interfacesAllowed } from "../../../stores/interfacesAllowedStore.js";
	import { interfaceStarts } from "../../../stores/interfaceStartsStore.js";
	import { openableInterface } from "../interface/manifest.js";
	import SaveSwitch from "../SaveSwitch.svelte";
	import Section from "./Section.svelte";

	export let ext;
</script>

{#if $interfacesAllowed && openableInterface(ext.manifest)?.background}
	<Section title="Interface">
		<SaveSwitch
			label="Start with the project"
			labelled
			value={!$interfaceStarts.off.includes(ext.packageId)}
			onChange={(on) => interfaceStarts.turn(ext.packageId, on)}
			refused={(on) => (on ? "Not turned on" : "Not turned off")}
		/>
	</Section>
{/if}
