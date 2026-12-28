<script>
	// The Extensions sidebar, narrowed by the search: the project's extensions
	// with their status and version, then what removed ones left behind, or
	// the library's packages. A pick selects one in its store. + installs a
	// package file, or only saves it in the library.
	import { getContext } from "svelte";
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import { Plus } from "lucide-svelte";
	import DockHeader from "../dock/DockHeader.svelte";
	import { mobile, phoneWidth } from "../platform.js";
	import { toastDone } from "../toasts.js";
	import { startInstall } from "./approval.js";
	import DockRow from "./DockRow.svelte";
	import { STATUS, toastRefusal } from "./extensionText.js";
	import KeptRow from "./KeptRow.svelte";

	/** The extensions store. */
	export let store;
	/** The library store. */
	export let library;
	/** The rows the search leaves, for the page's arrow keys. */
	export let shown = [];
	/** The search input, focused by the dock strip and ⌘S. */
	export let searchInput = null;

	const toastStore = getToastStore();
	const app = { store, modalStore: getModalStore(), toastStore };
	const dock = getContext("dock");
	let fileInput;
	let installing = false;

	async function picked() {
		const file = fileInput.files?.[0];
		// Emptied, so picking the same file again is a change.
		fileInput.value = "";
		if (!file) return;
		const bytes = async () => new Uint8Array(await file.arrayBuffer());
		installing = true;
		const added = inLibrary ? await toLibrary(bytes) : await startInstall(app, async () => store.install(await bytes()));
		// The open dock covers a phone's page: close it on the one added, as a pick does.
		if (added && $phoneWidth) dock?.collapse();
		installing = false;
	}

	async function toLibrary(bytes) {
		try {
			const { name, version } = await library.addFile(await bytes());
			toastDone(toastStore, `${name} ${version} added to library`);
			return true;
		} catch (err) {
			toastRefusal(toastStore, "Not added", err);
			return false;
		}
	}
	$: actions = [{ label: inLibrary ? "Add file to library" : "Install from file", icon: Plus, compact: true, disabled: installing, onClick: () => fileInput.click() }];

	let search = "";
	$: text = search.trim().toLowerCase();
	$: inLibrary = $store.place === "library";
	$: all = inLibrary ? $library.packages : $store.installed;
	const matching = (items, text) => items.filter((e) => `${e.name} ${e.packageId}`.toLowerCase().includes(text));
	$: shown = matching(all, text);
	$: kept = inLibrary ? [] : matching($library.kept, text);
	$: segments = {
		label: "Where",
		value: $store.place,
		onChange: show,
		options: [
			{ key: "project", label: "This project", count: $store.installed.length },
			{ key: "library", label: "Library", count: $library.packages.length },
		],
	};
	function show(place) {
		store.setPlace(place);
		// Another client's change to the library isn't announced.
		if (place === "library") library.reload();
	}
</script>

<div class="flex h-full min-h-0 flex-col">
	<DockHeader
		title="Extensions"
		count={shown.length === all.length ? all.length : `${shown.length} of ${all.length}`}
		searchValue={search}
		searchPlaceholder="Search extensions"
		onSearch={(value) => (search = value)}
		bind:searchInput
		{actions}
		{segments}
	/>
	<!-- A phone's file picker doesn't know the type, and would offer nothing. -->
	<input bind:this={fileInput} type="file" class="hidden" accept={$mobile ? undefined : ".marasi-ext"} data-testid="extension-file" on:change={picked} />
	<div class="min-h-0 flex-1 overflow-auto" role="listbox" aria-label="Extensions">
		{#if inLibrary}
			{#each shown as pkg (pkg.packageId)}
				<DockRow item={pkg} on={pkg.packageId === $library.selected?.packageId} note={pkg.autoInclude ? "New projects" : ""} onPick={() => library.select(pkg.packageId)} />
			{/each}
		{:else}
			{#each shown as ext (ext.id)}
				{@const status = STATUS[ext.status]}
				<DockRow
					item={ext}
					on={ext.id === $store.selected?.id}
					dot={status.dot}
					dotTitle={status.label}
					note={status.tone ? status.label : ext.differsFromLibrary ? "Differs from library" : ""}
					tone={status.tone ?? "opacity-60"}
					onPick={() => store.select(ext.id)}
				/>
			{/each}
		{/if}
		{#if !shown.length && (inLibrary ? $library : $store).loaded}
			<p class="p-4 text-center text-xs opacity-60">{text ? "No matching extensions" : "No extensions yet"}</p>
		{/if}
	</div>
	{#if kept.length}
		<div class="max-h-[40%] flex-none overflow-auto border-t border-surface-500/30 px-3 py-2 text-2xs">
			<h3 class="text-3xs font-bold uppercase tracking-wider opacity-50">Kept data</h3>
			<ul class="divide-y divide-surface-500/20">
				{#each kept as copy (copy.id)}<KeptRow {copy} named />{/each}
			</ul>
		</div>
	{/if}
</div>
