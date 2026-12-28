<script>
	// The Extensions sidebar: the project's extensions with their status and
	// version, narrowed by the search. A pick selects one in the store, and +
	// installs a package file.
	import { getContext } from "svelte";
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import { Plus } from "lucide-svelte";
	import DockHeader from "../dock/DockHeader.svelte";
	import { reveal } from "../dock/dock.js";
	import { mobile, phoneWidth } from "../platform.js";
	import { startInstall } from "./approval.js";
	import { STATUS } from "./extensionText.js";

	/** The extensions store. */
	export let store;
	/** The extensions the search leaves, for the page's arrow keys. */
	export let shown = [];
	/** The search input, focused by the dock strip and ⌘S. */
	export let searchInput = null;

	const app = { store, modalStore: getModalStore(), toastStore: getToastStore() };
	const dock = getContext("dock");
	let fileInput;
	let installing = false;

	async function picked() {
		const file = fileInput.files?.[0];
		// Emptied, so picking the same file again is a change.
		fileInput.value = "";
		if (!file) return;
		installing = true;
		const installed = await startInstall(app, async () => store.install(new Uint8Array(await file.arrayBuffer())));
		// The open dock covers a phone's page: close it on the one installed, as a pick does.
		if (installed && $phoneWidth) dock?.collapse();
		installing = false;
	}
	$: actions = [{ label: "Install from file", icon: Plus, compact: true, disabled: installing, onClick: () => fileInput.click() }];

	let search = "";
	$: text = search.trim().toLowerCase();
	$: shown = $store.installed.filter((e) => `${e.name} ${e.packageId}`.toLowerCase().includes(text));
	$: total = $store.installed.length;
</script>

<div class="flex h-full min-h-0 flex-col">
	<DockHeader
		title="Extensions"
		count={shown.length === total ? total : `${shown.length} of ${total}`}
		searchValue={search}
		searchPlaceholder="Search extensions"
		onSearch={(value) => (search = value)}
		bind:searchInput
		{actions}
	/>
	<!-- A phone's file picker doesn't know the type, and would offer nothing. -->
	<input bind:this={fileInput} type="file" class="hidden" accept={$mobile ? undefined : ".marasi-ext"} data-testid="extension-file" on:change={picked} />
	<div class="min-h-0 flex-1 overflow-auto" role="listbox" aria-label="Extensions">
		{#each shown as ext (ext.id)}
			{@const on = ext.id === $store.selected?.id}
			{@const status = STATUS[ext.status]}
			<button
				type="button"
				role="option"
				aria-selected={on}
				data-dock-pick
				data-testid="extension-row"
				class="ext-row relative flex w-full items-center gap-2 border-b border-surface-500/20 px-3 py-1.5 text-left text-2xs {on
					? 'bg-primary-500/10'
					: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
				title={ext.packageId}
				use:reveal={on}
				on:click={() => store.select(ext.id)}
			>
				{#if on}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
				<span class="h-2 w-2 flex-none rounded-full {status.dot}" title={status.label}></span>
				<span class="min-w-0 flex-1 truncate font-semibold">{ext.name}</span>
				{#if status.tone}<span class="flex-none text-3xs {status.tone}">{status.label}</span>{/if}
				<span class="max-w-[40%] flex-none truncate font-mono text-3xs opacity-60">{ext.version}</span>
			</button>
		{:else}
			{#if $store.loaded}<p class="p-4 text-center text-xs opacity-60">{text ? "No matching extensions" : "No extensions yet"}</p>{/if}
		{/each}
	</div>
</div>

<style>
	:global(html.mobile) .ext-row {
		padding-top: 0.625rem;
		padding-bottom: 0.625rem;
		font-size: 0.75rem;
	}
</style>
