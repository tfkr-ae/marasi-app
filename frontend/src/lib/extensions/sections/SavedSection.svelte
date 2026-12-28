<script>
	// What the extension keeps in the project.
	import { extensionsStore } from "../../../stores/extensionsStore.js";
	import { savedText } from "../extensionText.js";
	import Section from "./Section.svelte";

	/** Every section gets it; this one reads what the store holds of it. */
	export const ext = undefined;
	$: saved = $extensionsStore.saved;
</script>

<Section title="Saved in this project">
	<p class={saved && !savedText(saved) ? "opacity-60" : ""}>{saved ? savedText(saved) || "Nothing yet" : ""}</p>
</Section>
