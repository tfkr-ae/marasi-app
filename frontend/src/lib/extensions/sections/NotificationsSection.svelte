<script>
	// Whether the extension's notifications show, in this project.
	import { extensionNotifications } from "../../../stores/extensionNotificationsStore.js";
	import SaveSwitch from "../SaveSwitch.svelte";
	import Section from "./Section.svelte";

	export let ext;
</script>

<Section title="Notifications">
	<SaveSwitch
		label="Show notifications"
		labelled
		value={!$extensionNotifications.has(ext.id)}
		onChange={(on) => extensionNotifications.setMuted(ext.id, !on)}
		refused={(on) => (on ? "Not unmuted" : "Not muted")}
	/>
</Section>
