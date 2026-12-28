<script>
	// Whether a library package goes into every new project.
	import { extensionLibrary } from "../../../stores/extensionLibraryStore.js";
	import SaveSwitch from "../SaveSwitch.svelte";
	import Section from "./Section.svelte";

	export let ext;
</script>

<Section title="New projects">
	<SaveSwitch label="Add to new projects" labelled value={ext.autoInclude} onChange={(on) => extensionLibrary.setAutoInclude(ext.packageId, on)} />
</Section>
