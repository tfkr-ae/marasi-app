<script>
	// The selected library package: its title bar with Add to project and
	// Remove from library, then what it is and does.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { BookmarkPlus } from "lucide-svelte";
	import { extensionLibrary } from "../../stores/extensionLibraryStore.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { confirmModal } from "../modals.js";
	import { toastDone } from "../toasts.js";
	import { extensionsApp } from "./app.js";
	import { addToProject } from "./approval.js";
	import { toastRefusal } from "./extensionText.js";
	import OverviewTab from "./OverviewTab.svelte";
	import { declaredSettings } from "./settings.js";
	import AboutSection from "./sections/AboutSection.svelte";
	import CopiesSection from "./sections/CopiesSection.svelte";
	import LibrarySettingsSection from "./sections/LibrarySettingsSection.svelte";
	import NewProjectsSection from "./sections/NewProjectsSection.svelte";
	import PermissionsSection from "./sections/PermissionsSection.svelte";
	import TitleBar from "./TitleBar.svelte";

	/** One of extensionLibrary's `packages`. */
	export let pkg;

	const app = extensionsApp();
	const { modalStore, toastStore } = app;
	const WITH_SETTINGS = [
		{ key: "lead", sections: [AboutSection] },
		{ key: "main", sections: [LibrarySettingsSection] },
		{ key: "side", sections: [NewProjectsSection, PermissionsSection, CopiesSection] },
	];
	const WITHOUT_SETTINGS = [
		{ key: "lead", sections: [AboutSection] },
		{ key: "main", sections: [PermissionsSection] },
		{ key: "side", sections: [NewProjectsSection, CopiesSection] },
	];

	$: panes = declaredSettings(pkg).length ? WITH_SETTINGS : WITHOUT_SETTINGS;
	$: installed = $extensionsStore.installed.find((e) => e.packageId === pkg.packageId);
	let busy = false;

	async function add() {
		busy = true;
		await addToProject(app, pkg);
		busy = false;
	}

	function remove() {
		const { packageId, name } = pkg;
		modalStore.trigger(
			confirmModal({
				title: `Remove ${name} from your library?`,
				body: "Projects keep their copy",
				buttonTextConfirm: "Remove",
				response: async (ok) => {
					if (!ok) return;
					try {
						await extensionLibrary.remove(packageId);
						toastDone(toastStore, `${name} removed from library`);
					} catch (err) {
						toastRefusal(toastStore, "Not removed", err);
					}
				},
			}),
		);
	}
</script>

<TitleBar item={pkg} removeLabel="Remove from library" onRemove={remove}>
	{#if installed}
		<button type="button" class="btn btn-sm flex-none {neutralVariant($modeCurrent)}" on:click={() => extensionsStore.select(installed.id)}>Open in project</button>
	{:else}
		<button type="button" class="btn btn-sm flex-none {primaryVariant($modeCurrent)}" disabled={busy} on:click={add}>
			<span class="btn-content"><BookmarkPlus size={13} class="mr-1" aria-hidden="true" />Add to project</span>
		</button>
	{/if}
</TitleBar>
<div class="min-h-0 flex-1"><OverviewTab ext={pkg} {panes} /></div>
