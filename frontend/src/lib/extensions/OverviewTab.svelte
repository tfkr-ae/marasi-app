<script>
	// The Overview: one component per section, in three panes. The room beside
	// the dock sets the columns: one, then two (the side pane under the lead
	// one), then three. Each section gets `ext` and draws its own heading.
	// A phone has the settings in a tab of their own (SettingsTab.svelte).
	import { phoneWidth } from "../platform.js";
	import ActionsSection from "./sections/ActionsSection.svelte";
	import AboutSection from "./sections/AboutSection.svelte";
	import MessagesSection from "./sections/MessagesSection.svelte";
	import PermissionsSection from "./sections/PermissionsSection.svelte";
	import SavedSection from "./sections/SavedSection.svelte";
	import { SETTINGS_SECTIONS } from "./SettingsTab.svelte";

	export let ext;

	/** The panes, `[{key, sections}]`, of a view of its own (LibraryPackage.svelte). */
	export let panes = null;
	$: shown = panes ?? [
		{ key: "lead", sections: [AboutSection, ActionsSection, SavedSection] },
		{ key: "main", sections: SETTINGS_SECTIONS },
		{ key: "side", sections: [PermissionsSection, MessagesSection] },
	].filter(({ key }) => !$phoneWidth || key !== "main");
</script>

<div class="ext-overview h-full overflow-auto text-xs" data-testid="extension-overview">
	<div class="ext-panes">
		{#each shown as pane (pane.key)}
			<div class="ext-pane ext-pane-{pane.key}">
				{#each pane.sections as section}<svelte:component this={section} {ext} />{/each}
			</div>
		{/each}
	</div>
</div>

<style>
	.ext-overview {
		container-type: inline-size;
	}
	.ext-panes {
		display: grid;
		min-height: 100%;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
	}
	.ext-pane {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 1.5rem;
		padding: 1rem;
	}
	.ext-pane + .ext-pane {
		padding-top: 0.5rem;
	}
	@container (min-width: 42rem) {
		.ext-panes {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			grid-template-rows: auto 1fr;
			align-content: stretch;
		}
		.ext-pane + .ext-pane-main {
			grid-column: 2;
			grid-row: 1 / 3;
			border-left: 1px solid rgb(var(--color-surface-500) / 0.3);
			padding-top: 1rem;
		}
		.ext-pane-side {
			grid-column: 1;
			grid-row: 2;
		}
	}
	@container (min-width: 72rem) {
		.ext-panes {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			grid-template-rows: 1fr;
		}
		.ext-pane + .ext-pane-main {
			grid-row: 1;
		}
		.ext-pane + .ext-pane-side {
			grid-column: 3;
			grid-row: 1;
			border-left: 1px solid rgb(var(--color-surface-500) / 0.3);
			padding-top: 1rem;
		}
	}
</style>
