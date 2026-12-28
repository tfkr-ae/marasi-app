<script>
	// The extension's saved data in the project.
	import { savedText } from "../extensionText.js";
	import Section from "./Section.svelte";

	export let ext;
	$: saved = ext.saved;
</script>

<Section title="Saved data">
	<p class={saved && !savedText(saved) ? "text-dim-60" : ""}>{saved ? savedText(saved) || "Nothing yet" : ""}</p>
</Section>
