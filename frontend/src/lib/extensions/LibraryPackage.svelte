<script>
	// The selected library package: its title bar with Add to project and
	// Remove from library, then what it is and does.
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { BookmarkPlus, Trash2 } from "lucide-svelte";
	import { extensionLibrary } from "../../stores/extensionLibraryStore.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { confirmModal } from "../modals.js";
	import { phoneWidth } from "../platform.js";
	import { toastDone } from "../toasts.js";
	import { addToProject } from "./approval.js";
	import { toastRefusal } from "./extensionText.js";
	import OverviewTab from "./OverviewTab.svelte";
	import AboutSection from "./sections/AboutSection.svelte";
	import KeptSection from "./sections/KeptSection.svelte";
	import NewProjectsSection from "./sections/NewProjectsSection.svelte";
	import PermissionsSection from "./sections/PermissionsSection.svelte";

	/** One of extensionLibrary's `packages`. */
	export let pkg;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const PANES = [
		{ key: "lead", sections: [AboutSection] },
		{ key: "main", sections: [PermissionsSection] },
		{ key: "side", sections: [NewProjectsSection, KeptSection] },
	];

	$: installed = $extensionsStore.installed.find((e) => e.packageId === pkg.packageId);
	let busy = false;

	async function add() {
		busy = true;
		await addToProject({ store: extensionsStore, library: extensionLibrary, modalStore, toastStore }, pkg);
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

<header class="flex h-12 flex-none items-center gap-2 border-b border-surface-500/30 px-4" data-testid="library-header">
	<h1 class="min-w-0 flex-initial truncate text-sm font-bold" title="{pkg.name} · {pkg.packageId}">{pkg.name}</h1>
	<span class="max-w-[30%] flex-none truncate font-mono text-2xs opacity-60">{pkg.version}</span>
	<span class="min-w-0 flex-1 truncate font-mono text-2xs opacity-60">{$phoneWidth ? "" : pkg.packageId}</span>
	{#if installed}
		<button type="button" class="btn btn-sm flex-none {neutralVariant($modeCurrent)}" on:click={() => extensionsStore.select(installed.id)}>Open in project</button>
	{:else}
		<button type="button" class="btn btn-sm flex-none {primaryVariant($modeCurrent)}" disabled={busy} on:click={add}>
			<span class="btn-content"><BookmarkPlus size={13} class="mr-1" aria-hidden="true" />Add to project</span>
		</button>
	{/if}
	<button type="button" class="btn btn-sm flex-none px-2.5 {primaryVariant($modeCurrent)}" title="Remove from library" aria-label="Remove from library" on:click={remove}>
		<span class="flex h-5 items-center"><Trash2 size={14} aria-hidden="true" /></span>
	</button>
</header>
<div class="min-h-0 flex-1"><OverviewTab ext={pkg} panes={PANES} /></div>
