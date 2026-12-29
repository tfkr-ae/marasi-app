<script>
	// Variant A (Dockyard Split) Workshop sidebar:
	// - Standard DockHeader with `Bench | Rigs` segmented switch at the top
	// - In Bench mode: search, `All | Scripts | Hooks` filter, `+ Snippet` inline
	//   creator, Project & Snippet library sections with inline rename, copy
	//   between scopes, delete, and phone-accessible secondary actions.
	// - In Rigs mode: installed rigs preview list (Ticket 09 fleshes out full Rig editing).
	import { getContext, tick } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { ArrowUpRight, Check, Copy, Hammer, Pencil, Plus, Trash2, X } from "lucide-svelte";
	import DockHeader from "../dock/DockHeader.svelte";
	import { STATUS } from "../extensions/extensionText.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { confirmModal } from "../modals.js";
	import { phoneWidth } from "../platform.js";
	import { toastDone, toastError } from "../toasts.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { snippetKey } from "../../stores/createWorkshopStore.js";
	import { workshopStore } from "../../stores/workshopStore.js";
	import { filterSnippets, isSnippetAttached, isSnippetPending } from "./benchView.js";
	import { defaultSnippetCode } from "./promote.js";

	export let searchInput = null;
	export let onPromote = () => {};

	const dock = getContext("dock");
	const modalStore = getModalStore();
	const toastStore = getToastStore();

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: mode = $workshopStore.mode;
	$: search = $workshopStore.search;
	$: kindFilter = $workshopStore.kindFilter;
	$: selected = $workshopStore.selected;

	$: allProject = $workshopStore.projectSnippets;
	$: allLibrary = $workshopStore.librarySnippets;
	$: totalSnippets = allProject.length + allLibrary.length;

	$: shownProject = filterSnippets(allProject, { search, kind: kindFilter });
	$: shownLibrary = filterSnippets(allLibrary, { search, kind: kindFilter });
	$: shownTotal = shownProject.length + shownLibrary.length;

	$: rigSearch = search.trim().toLowerCase();
	$: shownRigs = ($extensionsStore.installed ?? []).filter((r) =>
		!rigSearch || `${r.name} ${r.packageId}`.toLowerCase().includes(rigSearch),
	);

	// Inline creation form state
	let creating = false;
	let newName = "";
	let newKind = "script";
	let newScope = "project";
	let createInput;
	let busy = false;

	// Inline rename state
	let renamingKey = null;
	let renameText = "";
	let renameInput;

	export async function openCreate(kind = "script", scope = "project") {
		if (mode !== "bench") workshopStore.setMode("bench");
		creating = true;
		newKind = kind;
		newScope = scope;
		newName = "";
		await tick();
		createInput?.focus();
	}

	async function submitCreate() {
		if (busy) return;
		const name = newName.trim() || (newKind === "hook" ? "Untitled hook" : "Untitled script");
		busy = true;
		try {
			await workshopStore.createSnippet({
				scope: newScope,
				name,
				kind: newKind,
				code: defaultSnippetCode(newKind),
			});
			creating = false;
			newName = "";
			toastDone(toastStore, `Created "${name}"`);
			if ($phoneWidth) dock?.collapse();
		} catch (err) {
			toastError(toastStore, "Failed to create snippet", err);
		} finally {
			busy = false;
		}
	}

	async function startRename(snippet, event) {
		event?.stopPropagation();
		renamingKey = snippetKey(snippet.scope, snippet.id);
		renameText = snippet.name;
		await tick();
		renameInput?.focus();
		renameInput?.select();
	}

	async function commitRename(snippet) {
		const trimmed = renameText.trim();
		renamingKey = null;
		if (!trimmed || trimmed === snippet.name) return;
		try {
			await workshopStore.updateSnippet(snippet.scope, snippet.id, { name: trimmed });
			toastDone(toastStore, `Renamed to "${trimmed}"`);
		} catch (err) {
			toastError(toastStore, "Failed to rename snippet", err);
		}
	}

	function cancelRename() {
		renamingKey = null;
		renameText = "";
	}

	async function copyBetweenScopes(snippet, event) {
		event?.stopPropagation();
		const targetScope = snippet.scope === "library" ? "project" : "library";
		try {
			const copied = await workshopStore.copySnippet(snippet.scope, snippet.id, targetScope);
			if (copied) {
				toastDone(
					toastStore,
					targetScope === "library" ? `Copied "${snippet.name}" to snippet library` : `Copied "${snippet.name}" to project`,
				);
			}
		} catch (err) {
			toastError(toastStore, "Failed to copy snippet", err);
		}
	}

	function confirmDelete(snippet, event) {
		event?.stopPropagation();
		modalStore.trigger(
			confirmModal({
				title: "Delete snippet",
				body: `Delete "${snippet.name}" from ${snippet.scope === "library" ? "the snippet library" : "this project"}?`,
				buttonTextConfirm: "Delete",
				response: async (confirmed) => {
					if (!confirmed) return;
					try {
						await workshopStore.deleteSnippet(snippet.scope, snippet.id);
						toastDone(toastStore, `Deleted "${snippet.name}"`);
					} catch (err) {
						toastError(toastStore, "Failed to delete snippet", err);
					}
				},
			}),
		);
	}

	$: benchActions =
		mode === "bench"
			? [{ label: "New snippet", icon: Plus, compact: true, onClick: () => openCreate(kindFilter === "hook" ? "hook" : "script", "project") }]
			: [];

	$: kindSegments =
		mode === "bench"
			? {
					label: "Filter snippets",
					value: kindFilter,
					onChange: (value) => workshopStore.setKindFilter(value),
					options: [
						{ key: "all", label: "All", count: totalSnippets },
						{ key: "script", label: "Scripts", count: allProject.filter((s) => s.kind === "script").length + allLibrary.filter((s) => s.kind === "script").length },
						{ key: "hook", label: "Hooks", count: allProject.filter((s) => s.kind === "hook").length + allLibrary.filter((s) => s.kind === "hook").length },
					],
				}
			: null;
</script>

<div class="flex h-full min-h-0 flex-col">
	<DockHeader
		title="Workshop"
		count={mode === "bench"
			? shownTotal === totalSnippets
				? totalSnippets
				: `${shownTotal} of ${totalSnippets}`
			: shownRigs.length}
		searchValue={search}
		searchPlaceholder={mode === "bench" ? "Search snippets…" : "Search rigs…"}
		onSearch={(value) => workshopStore.setSearch(value)}
		bind:searchInput
		actions={benchActions}
		segments={kindSegments}
	>
		<svelte:fragment slot="controls">
			<div class="flex bg-surface-500/10 text-2xs" role="group" aria-label="Workshop mode">
				<button
					type="button"
					class="h-7 flex-1 whitespace-nowrap px-2 font-semibold {mode === 'bench' ? primary : 'hover:bg-surface-500/10'}"
					aria-pressed={mode === "bench"}
					data-testid="workshop-mode-bench"
					on:click={() => workshopStore.setMode("bench")}
				>
					Bench
				</button>
				<button
					type="button"
					class="h-7 flex-1 whitespace-nowrap px-2 font-semibold {mode === 'rigs' ? primary : 'hover:bg-surface-500/10'}"
					aria-pressed={mode === "rigs"}
					data-testid="workshop-mode-rigs"
					on:click={() => workshopStore.setMode("rigs")}
				>
					Rigs
				</button>
			</div>
		</svelte:fragment>
	</DockHeader>

	{#if mode === "bench"}
		{#if creating}
			<form
				class="flex-none space-y-2 border-b border-surface-500/30 bg-surface-100 p-3 text-xs dark:bg-surface-800"
				on:submit|preventDefault={submitCreate}
				data-testid="workshop-create-form"
			>
				<input
					bind:this={createInput}
					type="text"
					class="field-focus h-8 w-full border-0 bg-surface-500/10 px-2 text-xs focus:ring-0"
					placeholder="Snippet name"
					aria-label="Snippet name"
					bind:value={newName}
					on:keydown={(e) => e.key === "Escape" && (creating = false)}
				/>
				<div class="flex gap-2">
					<div class="flex flex-1 bg-surface-500/10 text-2xs" role="group" aria-label="Snippet kind">
						<button
							type="button"
							class="h-7 flex-1 px-2 {newKind === 'script' ? primary : 'hover:bg-surface-500/10'}"
							aria-pressed={newKind === "script"}
							on:click={() => (newKind = "script")}
						>Script</button>
						<button
							type="button"
							class="h-7 flex-1 px-2 {newKind === 'hook' ? primary : 'hover:bg-surface-500/10'}"
							aria-pressed={newKind === "hook"}
							on:click={() => (newKind = "hook")}
						>Hook</button>
					</div>
					<div class="flex flex-1 bg-surface-500/10 text-2xs" role="group" aria-label="Snippet scope">
						<button
							type="button"
							class="h-7 flex-1 px-2 {newScope === 'project' ? primary : 'hover:bg-surface-500/10'}"
							aria-pressed={newScope === "project"}
							on:click={() => (newScope = "project")}
						>Project</button>
						<button
							type="button"
							class="h-7 flex-1 px-2 {newScope === 'library' ? primary : 'hover:bg-surface-500/10'}"
							aria-pressed={newScope === "library"}
							on:click={() => (newScope = "library")}
						>Library</button>
					</div>
				</div>
				<div class="flex justify-end gap-2">
					<button type="button" class="btn btn-sm {neutral}" on:click={() => (creating = false)}>Cancel</button>
					<button type="submit" class="btn btn-sm {primary}" disabled={busy}>Create</button>
				</div>
			</form>
		{/if}

		<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
			{#each [
				{ scope: "project", label: "Project snippets", items: shownProject, total: allProject.length },
				{ scope: "library", label: "Snippet library", items: shownLibrary, total: allLibrary.length },
			] as group (group.scope)}
				<div class="border-b border-surface-500/20">
					<div class="flex h-7 items-center justify-between bg-surface-100/70 px-3 dark:bg-surface-800/70">
						<span class="text-3xs font-bold uppercase tracking-wider text-dim-60">
							{group.label} ({group.items.length})
						</span>
						<button
							type="button"
							class="inline-flex h-5 items-center gap-0.5 px-1 text-3xs font-semibold text-dim-70 hover:bg-surface-500/15 hover:text-current"
							title="New {group.scope} snippet"
							on:click={() => openCreate(kindFilter === "hook" ? "hook" : "script", group.scope)}
						>
							<Plus size={11} aria-hidden="true" />New
						</button>
					</div>
					{#if group.items.length}
						<div role="listbox" aria-label={group.label}>
							{#each group.items as snippet (snippet.id)}
								{@const key = snippetKey(snippet.scope, snippet.id)}
								{@const isPicked = selected && selected.id === snippet.id && selected.scope === snippet.scope}
								{@const attached = isSnippetAttached(snippet, $workshopStore.hook)}
								{@const pending = isSnippetPending(snippet, $workshopStore.hook)}
								{@const dirty = Object.hasOwn($workshopStore.drafts, key) && $workshopStore.drafts[key] !== snippet.code}
								<div
									class="snippet-row group flex items-center gap-1.5 border-b border-surface-500/15 border-l-[3px] px-2.5 py-1.5 text-xs {isPicked
										? 'border-l-primary-500 bg-primary-500/15'
										: 'border-l-transparent hover:bg-surface-500/10'}"
								>
									{#if renamingKey === key}
										<form class="flex min-w-0 flex-1 items-center gap-1" on:submit|preventDefault={() => commitRename(snippet)}>
											<input
												bind:this={renameInput}
												type="text"
												class="field-focus h-6 min-w-0 flex-1 border-0 bg-surface-500/15 px-1.5 text-xs focus:ring-0"
												aria-label="Rename snippet"
												bind:value={renameText}
												on:keydown={(e) => e.key === "Escape" && cancelRename()}
											/>
											<button type="submit" class="inline-flex h-6 w-6 flex-none items-center justify-center hover:bg-surface-500/20" aria-label="Save name">
												<Check size={13} aria-hidden="true" />
											</button>
											<button type="button" class="inline-flex h-6 w-6 flex-none items-center justify-center hover:bg-surface-500/20" aria-label="Cancel rename" on:click={cancelRename}>
												<X size={13} aria-hidden="true" />
											</button>
										</form>
									{:else}
										<button
											type="button"
											role="option"
											aria-selected={isPicked}
											data-dock-pick
											class="flex min-w-0 flex-1 items-center gap-1.5 text-left"
											on:click={() => workshopStore.selectSnippet(snippet.scope, snippet.id)}
										>
											<span
												class="flex-none px-1 py-px font-mono text-3xs font-semibold uppercase {snippet.kind === 'hook'
													? 'bg-tertiary-500/25 text-tertiary-700 dark:text-tertiary-400'
													: 'bg-surface-500/15 text-dim-70'}"
											>
												{snippet.kind === "hook" ? "HOOK" : "SCR"}
											</span>
											{#if attached}
												<span class="h-2 w-2 flex-none rounded-full bg-success-500" title="Attached Bench hook" aria-label="Attached"></span>
											{:else if pending}
												<span class="h-2 w-2 flex-none rounded-full bg-warning-500" title="Pending trust" aria-label="Pending trust"></span>
											{/if}
											<span class="min-w-0 flex-1 truncate font-medium">{snippet.name}</span>
											{#if dirty}
												<span class="flex-none text-2xs text-primary-500" title="Unsaved changes" aria-label="Unsaved">●</span>
											{/if}
										</button>
										<div class="flex flex-none items-center gap-0.5 {$phoneWidth || isPicked ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}">
											<button
												type="button"
												class="inline-flex h-6 w-6 items-center justify-center text-dim-70 hover:bg-surface-500/20 hover:text-current"
												title="Rename snippet"
												aria-label="Rename {snippet.name}"
												on:click={(e) => startRename(snippet, e)}
											>
												<Pencil size={12} aria-hidden="true" />
											</button>
											<button
												type="button"
												class="inline-flex h-6 w-6 items-center justify-center text-dim-70 hover:bg-surface-500/20 hover:text-current"
												title={snippet.scope === "library" ? "Copy to project" : "Copy to library"}
												aria-label={snippet.scope === "library" ? `Copy ${snippet.name} to project` : `Copy ${snippet.name} to library`}
												on:click={(e) => copyBetweenScopes(snippet, e)}
											>
												<Copy size={12} aria-hidden="true" />
											</button>
											<button
												type="button"
												class="inline-flex h-6 w-6 items-center justify-center text-dim-70 hover:bg-error-500/20 hover:text-error-600 dark:hover:text-error-400"
												title="Delete snippet"
												aria-label="Delete {snippet.name}"
												on:click={(e) => confirmDelete(snippet, e)}
											>
												<Trash2 size={12} aria-hidden="true" />
											</button>
										</div>
									{/if}
								</div>
							{/each}
						</div>
					{:else if $workshopStore.loaded}
						<p class="px-3 py-2 text-2xs text-dim-50">
							{search || kindFilter !== "all" ? "No matching snippets" : `No ${group.scope} snippets yet`}
						</p>
					{/if}
				</div>
			{/each}
		</div>

		{#if $phoneWidth && selected}
			<!-- Phone secondary actions cleanly accessible from the Dock -->
			<div class="flex-none space-y-1.5 border-t border-surface-500/30 bg-surface-100 p-3 dark:bg-surface-800">
				<div class="truncate text-3xs font-bold uppercase tracking-wider text-dim-60">Selected: {selected.name}</div>
				<div class="flex flex-wrap gap-2">
					<button
						type="button"
						class="btn btn-sm flex-1 {neutral}"
						on:click={() => copyBetweenScopes(selected)}
					>
						<Copy size={13} class="mr-1" aria-hidden="true" />
						{selected.scope === "library" ? "Copy to project" : "Copy to library"}
					</button>
					<button
						type="button"
						class="btn btn-sm flex-1 {primary}"
						on:click={() => {
							dock?.collapse();
							onPromote(selected);
						}}
					>
						<Hammer size={13} class="mr-1" aria-hidden="true" />
						Promote to Rig
					</button>
				</div>
			</div>
		{/if}
	{:else}
		<!-- Rigs mode stub list (Ticket 09 adds full file tree & rig editor) -->
		<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
			{#if shownRigs.length}
				<div role="listbox" aria-label="Project rigs">
					{#each shownRigs as rig (rig.id)}
						{@const status = STATUS[rig.status] ?? STATUS.disabled}
						{@const picked = rig.id === $extensionsStore.selected?.id}
						<button
							type="button"
							role="option"
							aria-selected={picked}
							data-dock-pick
							class="flex w-full items-center gap-2 border-b border-surface-500/15 border-l-[3px] px-3 py-2 text-left text-xs {picked
								? 'border-l-primary-500 bg-primary-500/15'
								: 'border-l-transparent hover:bg-surface-500/10'}"
							on:click={() => extensionsStore.select(rig.id)}
						>
							<span class="h-2 w-2 flex-none rounded-full {status.dot}" title={status.label} aria-hidden="true"></span>
							<div class="min-w-0 flex-1">
								<div class="truncate font-semibold">{rig.name}</div>
								<div class="truncate font-mono text-3xs text-dim-60">{rig.packageId} · {rig.version}</div>
							</div>
							<ArrowUpRight size={13} class="flex-none text-dim-50" aria-hidden="true" />
						</button>
					{/each}
				</div>
			{:else if $extensionsStore.loaded}
				<p class="p-4 text-center text-xs text-dim-60">
					{rigSearch ? "No matching rigs" : "No rigs installed in this project yet."}
				</p>
			{/if}
		</div>
	{/if}
</div>
