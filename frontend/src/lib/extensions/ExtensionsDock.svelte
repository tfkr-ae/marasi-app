<script>
	// The Extensions sidebar, narrowed by the search: the project's extensions
	// with their status and version, then the saved data of removed ones, or
	// the library's packages. A pick selects one in its store. + installs a
	// package file, or only saves it in the library.
	import { getContext } from "svelte";
	import { Plus } from "lucide-svelte";
	import DockHeader from "../dock/DockHeader.svelte";
	import { mobile, phoneWidth } from "../platform.js";
	import { extensionsApp } from "./app.js";
	import { installFile } from "./approval.js";
	import { pickFile } from "./pickFile.js";
	import DockRow from "./DockRow.svelte";
	import { STATUS } from "./extensionText.js";
	import SavedDataRow from "./SavedDataRow.svelte";
	import { addFileToLibrary } from "./toLibrary.js";

	/** The rows the search leaves, for the page's arrow keys. */
	export let shown = [];
	/** The search input, focused by the dock strip and ⌘S. */
	export let searchInput = null;

	const app = extensionsApp();
	const { store, library } = app;
	const dock = getContext("dock");
	let installing = false;

	// It goes where + was pressed, however long the picker stays open.
	function pick() {
		const place = store.place();
		const add = inLibrary ? addFileToLibrary : installFile;
		// A phone's file picker doesn't know the type, and would offer nothing.
		pickFile((file) => picked(file, add, place), { accept: $mobile ? "" : ".marasi-ext" });
	}
	async function picked(file, add, place) {
		const bytes = async () => new Uint8Array(await file.arrayBuffer());
		installing = true;
		const added = await add(app, bytes, place);
		// The open dock covers a phone's page: close it on the one added, as a pick does.
		if (added && $phoneWidth) dock?.collapse();
		installing = false;
	}

	$: actions = [{ label: inLibrary ? "Add file to library" : "Install from file", icon: Plus, compact: true, disabled: installing, onClick: pick }];

	let search = "";
	$: text = search.trim().toLowerCase();
	$: inLibrary = $store.place === "library";
	$: all = inLibrary ? $library.packages : $store.installed;
	const matching = (items, text) => items.filter((e) => `${e.name} ${e.packageId}`.toLowerCase().includes(text));
	$: shown = matching(all, text);
	$: copies = inLibrary ? [] : matching($library.copies, text);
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
	<div class="min-h-0 flex-1 overflow-auto">
		<div role="listbox" aria-label="Extensions">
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
					note={status.label}
					tone={status.tone ?? "text-dim-60"}
					extra={[ext.development && "Development", ext.differsFromLibrary && "Differs from library"].filter(Boolean).join(" · ")}
					onPick={() => store.select(ext.id)}
				/>
			{/each}
		{/if}
		</div>
		{#if !shown.length && (inLibrary ? $library : $store).loaded}
			<p class="p-4 text-center text-xs text-dim-60">{text ? "No matching extensions" : "No extensions yet"}</p>
		{/if}
	</div>
	{#if copies.length}
		<div class="max-h-[40%] flex-none overflow-auto border-t border-surface-500/30 px-3 py-2 text-2xs">
			<h3 class="text-3xs font-bold uppercase tracking-wider text-dim-50">Saved data</h3>
			<ul class="divide-y divide-surface-500/20">
				{#each copies as copy (copy.id)}<SavedDataRow {copy} named />{/each}
			</ul>
		</div>
	{/if}
</div>
