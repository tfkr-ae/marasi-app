<script>
	// Variant A (Dockyard Split) Workshop sidebar:
	// - Standard DockHeader with `Bench | Rigs` segmented switch at the top
	// - In Bench mode: search, `All | Scripts | Hooks` filter, `+ Snippet` inline
	//   creator, Project & Snippet library sections with inline rename, copy
	//   between scopes, delete, and phone-accessible secondary actions.
	// - In Rigs mode:
	//     * Desktop: Project rigs list + selected rig's Package files tree (create,
	//       upload binary/text asset, inline rename, delete, protected manifest.json,
	//       read-only index.json).
	//     * Phone (`phoneWidth`): clean Project rigs list + bottom `Add to library`
	//       and `Export .marasi-rig` actions (package file bar lives inside `Code` tab).
	import { getContext, onMount, tick } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import {
		BookmarkPlus,
		Check,
		Copy,
		Download,
		FileArchive,
		FileCode2,
		FileJson,
		FileText,
		Hammer,
		Lock,
		Pencil,
		Plus,
		Sparkles,
		Trash2,
		Upload,
		X,
	} from "lucide-svelte";
	import DockHeader from "../dock/DockHeader.svelte";
	import { extensionsApp } from "../extensions/app.js";
	import { STATUS, toastRefusal } from "../extensions/extensionText.js";
	import { pickFile } from "../extensions/pickFile.js";
	import { RIG_SKILL_NAME, rigSkillModal, skillStatusMeta, skillTriggerLabel } from "../extensions/rigSkill.js";
	import { addInstalledToLibrary } from "../extensions/toLibrary.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { confirmModal } from "../modals.js";
	import { mobile, phoneWidth } from "../platform.js";
	import { toastDone, toastError } from "../toasts.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { rigSkillStore } from "../../stores/rigSkillStore.js";
	import { snippetKey } from "../../stores/createWorkshopStore.js";
	import { workshopRigsStore } from "../../stores/workshopRigsStore.js";
	import { workshopStore } from "../../stores/workshopStore.js";
	import { filterSnippets, isSnippetAttached, isSnippetPending } from "./benchView.js";
	import { defaultSnippetCode } from "./promote.js";
	import {
		isBinaryFileEntry,
		isProtectedFile,
		isReadOnlyFile,
		validateRigFilePath,
	} from "./rigFiles.js";
	import { importPickedAsset } from "./uploadAsset.js";

	export let searchInput = null;
	export let onPromote = () => {};
	export let onNewRig = () => {};

	const dock = getContext("dock");
	const app = extensionsApp();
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
	$: selectedRig = $workshopRigsStore.selectedRig;
	$: rigSession = $workshopRigsStore.session;
	$: rigDirtyIds = new Set($workshopRigsStore.dirtyRigIds);
	$: rigDirtyPaths = $workshopRigsStore.dirtyPaths;
	$: rigOrderedPaths = $workshopRigsStore.orderedPaths;
	$: rigActiveFile = $workshopRigsStore.activeFile;
	$: skillMeta = skillStatusMeta($rigSkillStore.status, $rigSkillStore.mode);
	$: skillBtnLabel = skillTriggerLabel($rigSkillStore.status, $rigSkillStore.mode);

	onMount(() => {
		if (!$mobile && !$rigSkillStore.loaded) {
			rigSkillStore.load("");
		}
	});

	function openRigSkillModal() {
		modalStore.trigger(rigSkillModal());
	}

	// Bench inline creation form state
	let creating = false;
	let newName = "";
	let newKind = "script";
	let newScope = "project";
	let createInput;
	let busy = false;

	// Bench inline rename state
	let renamingKey = null;
	let renameText = "";
	let renameInput;

	// Rigs file tree inline create / rename state
	let creatingFile = false;
	let newFilePath = "";
	let newFileError = "";
	let newFileInput;

	let renamingFile = null;
	let renameFileText = "";
	let renameFileError = "";
	let renameFileInput;

	let addingLibrary = false;
	let exportingRig = false;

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
			toastRefusal(toastStore, "Could not create snippet", err);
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
			toastRefusal(toastStore, "Could not rename snippet", err);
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
					targetScope === "library" ? "Copied to library" : "Copied to project",
				);
			}
		} catch (err) {
			toastRefusal(toastStore, "Could not copy snippet", err);
		}
	}

	function confirmDelete(snippet, event) {
		event?.stopPropagation();
		modalStore.trigger(
			confirmModal({
				title: "Delete snippet",
				body: `Delete "${snippet.name}" from ${snippet.scope === "library" ? "the library" : "this project"}?`,
				buttonTextConfirm: "Delete",
				response: async (confirmed) => {
					if (!confirmed) return;
					try {
						await workshopStore.deleteSnippet(snippet.scope, snippet.id);
						toastDone(toastStore, `Deleted "${snippet.name}"`);
					} catch (err) {
						toastRefusal(toastStore, "Could not delete snippet", err);
					}
				},
			}),
		);
	}

	// ---- Rigs file tree handlers ----
	export async function openCreateFile() {
		if (mode !== "rigs") workshopStore.setMode("rigs");
		if (!selectedRig) return;
		creatingFile = true;
		newFilePath = "lib/";
		newFileError = "";
		await tick();
		newFileInput?.focus();
		newFileInput?.setSelectionRange(newFilePath.length, newFilePath.length);
	}

	function submitCreateFile() {
		if (!selectedRig) return;
		const check = validateRigFilePath(newFilePath);
		if (!check.ok) {
			newFileError = check.error;
			return;
		}
		const res = workshopRigsStore.createFile(selectedRig.id, check.path);
		if (!res.ok) {
			newFileError = res.error;
			return;
		}
		creatingFile = false;
		newFilePath = "";
		newFileError = "";
	}

	async function startRenameFile(path, event) {
		event?.stopPropagation();
		renamingFile = path;
		renameFileText = path;
		renameFileError = "";
		await tick();
		renameFileInput?.focus();
		renameFileInput?.select();
	}

	function commitRenameFile(oldPath) {
		if (!selectedRig) return;
		const next = renameFileText.trim();
		if (!next || next === oldPath) {
			renamingFile = null;
			renameFileError = "";
			return;
		}
		const res = workshopRigsStore.renameFile(selectedRig.id, oldPath, next);
		if (!res.ok) {
			renameFileError = res.error;
			return;
		}
		renamingFile = null;
		renameFileText = "";
		renameFileError = "";
	}

	function cancelRenameFile() {
		renamingFile = null;
		renameFileText = "";
		renameFileError = "";
	}

	function confirmDeleteFile(path, event) {
		event?.stopPropagation();
		if (!selectedRig) return;
		modalStore.trigger(
			confirmModal({
				title: "Delete file",
				body: `Delete "${path}" from ${selectedRig.name}? Save the rig to apply.`,
				buttonTextConfirm: "Delete",
				response: (confirmed) => {
					if (!confirmed) return;
					const res = workshopRigsStore.deleteFile(selectedRig.id, path);
					if (!res.ok) toastError(toastStore, res.error);
				},
			}),
		);
	}

	function uploadRigAsset() {
		if (!selectedRig) return;
		const rigId = selectedRig.id;
		pickFile(async (file) => {
			try {
				const res = await importPickedAsset(workshopRigsStore, rigId, file);
				if (res.ok) toastDone(toastStore, `Added ${res.path}`);
				else toastError(toastStore, res.error || "Could not add asset");
			} catch {
				toastError(toastStore, "Could not read asset file");
			}
		});
	}

	async function handleAddRigToLibrary() {
		if (!selectedRig || addingLibrary) return;
		addingLibrary = true;
		await addInstalledToLibrary(app, selectedRig);
		addingLibrary = false;
	}

	async function handleExportRig() {
		if (!selectedRig || exportingRig) return;
		exportingRig = true;
		try {
			const path = await workshopRigsStore.exportRig(selectedRig.id);
			if (path) toastDone(toastStore, `Exported ${selectedRig.name}`);
		} catch (err) {
			toastRefusal(toastStore, "Could not export rig", err);
		} finally {
			exportingRig = false;
		}
	}

	function fileIcon(path, entry) {
		if (isReadOnlyFile(path, rigSession?.readonlyFiles)) return Lock;
		if (isBinaryFileEntry(entry)) return FileArchive;
		if (path.endsWith(".json")) return FileJson;
		if (path.endsWith(".lua") || path.endsWith(".html") || path.endsWith(".css") || path.endsWith(".js")) {
			return FileCode2;
		}
		return FileText;
	}

	$: headerActions =
		mode === "bench"
			? [{ label: "New snippet", icon: Plus, compact: true, onClick: () => openCreate(kindFilter === "hook" ? "hook" : "script", "project") }]
			: [{ label: "New rig", icon: Plus, compact: true, onClick: onNewRig }];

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

<div class="workshop-dock flex h-full min-h-0 flex-col">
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
		actions={headerActions}
		segments={kindSegments}
	>
		<svelte:fragment slot="controls">
			<div class="flex bg-surface-500/10 text-2xs" role="group" aria-label="Workshop mode">
				<button
					type="button"
					class="dock-mode-btn h-7 flex-1 whitespace-nowrap px-2 font-semibold {mode === 'bench' ? primary : 'hover:bg-surface-500/10'}"
					aria-pressed={mode === "bench"}
					data-testid="workshop-mode-bench"
					on:click={() => workshopStore.setMode("bench")}
				>
					Bench
				</button>
				<button
					type="button"
					class="dock-mode-btn h-7 flex-1 whitespace-nowrap px-2 font-semibold {mode === 'rigs' ? primary : 'hover:bg-surface-500/10'}"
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
					name="snippetName"
					autocomplete="off"
					class="field-focus h-8 w-full border-0 bg-surface-500/10 px-2 text-xs focus:ring-0"
					placeholder="Snippet name…"
					aria-label="Snippet name"
					bind:value={newName}
					on:keydown={(e) => e.key === "Escape" && (creating = false)}
				/>
				<div class="flex gap-2">
					<div class="flex flex-1 bg-surface-500/10 text-2xs" role="group" aria-label="Snippet kind">
						<button
							type="button"
							class="dock-mode-btn h-7 flex-1 px-2 {newKind === 'script' ? primary : 'hover:bg-surface-500/10'}"
							aria-pressed={newKind === "script"}
							on:click={() => (newKind = "script")}
						>Script</button>
						<button
							type="button"
							class="dock-mode-btn h-7 flex-1 px-2 {newKind === 'hook' ? primary : 'hover:bg-surface-500/10'}"
							aria-pressed={newKind === "hook"}
							on:click={() => (newKind = "hook")}
						>Hook</button>
					</div>
					<div class="flex flex-1 bg-surface-500/10 text-2xs" role="group" aria-label="Snippet scope">
						<button
							type="button"
							class="dock-mode-btn h-7 flex-1 px-2 {newScope === 'project' ? primary : 'hover:bg-surface-500/10'}"
							aria-pressed={newScope === "project"}
							on:click={() => (newScope = "project")}
						>Project</button>
						<button
							type="button"
							class="dock-mode-btn h-7 flex-1 px-2 {newScope === 'library' ? primary : 'hover:bg-surface-500/10'}"
							aria-pressed={newScope === "library"}
							on:click={() => (newScope = "library")}
						>Library</button>
					</div>
				</div>
				<div class="flex justify-end gap-2">
					<button type="button" class="btn btn-sm {neutral}" on:click={() => (creating = false)}>Cancel</button>
					<button type="submit" class="btn btn-sm {primary}" disabled={busy}>{busy ? "Creating…" : "Create"}</button>
				</div>
			</form>
		{/if}

		<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
			{#each [
				{ scope: "project", label: "Project snippets", items: shownProject, total: allProject.length },
				{ scope: "library", label: "Snippet library", items: shownLibrary, total: allLibrary.length },
			] as group (group.scope)}
				<div class="border-b border-surface-500/20">
					<div class="flex min-h-[1.75rem] items-center justify-between bg-surface-100/70 px-3 dark:bg-surface-800/70">
						<span class="text-3xs font-bold uppercase tracking-wider tabular-nums text-dim-60">
							{group.label} ({group.items.length})
						</span>
						<button
							type="button"
							class="dock-compact-btn inline-flex h-5 items-center gap-0.5 px-1 text-3xs font-semibold text-dim-70 hover:bg-surface-500/15 hover:text-current"
							title="New {group.scope} snippet"
							aria-label="New {group.scope} snippet"
							on:click={() => openCreate(kindFilter === "hook" ? "hook" : "script", group.scope)}
						>
							<Plus size={11} aria-hidden="true" />New
						</button>
					</div>
					{#if group.items.length}
						<ul aria-label={group.label}>
							{#each group.items as snippet (snippet.id)}
								{@const key = snippetKey(snippet.scope, snippet.id)}
								{@const isPicked = selected && selected.id === snippet.id && selected.scope === snippet.scope}
								{@const attached = isSnippetAttached(snippet, $workshopStore.hook)}
								{@const pending = isSnippetPending(snippet, $workshopStore.hook)}
								{@const dirty = Object.hasOwn($workshopStore.drafts, key) && $workshopStore.drafts[key] !== snippet.code}
								<li
									class="snippet-row group flex items-center gap-1.5 border-b border-surface-500/15 border-l-[3px] px-2.5 py-1.5 text-xs {isPicked
										? 'border-l-primary-500 bg-primary-500/15'
										: 'border-l-transparent hover:bg-surface-500/10'}"
								>
									{#if renamingKey === key}
										<form class="flex min-w-0 flex-1 items-center gap-1" on:submit|preventDefault={() => commitRename(snippet)}>
											<input
												bind:this={renameInput}
												type="text"
												name="renameSnippet"
												autocomplete="off"
												class="field-focus h-6 min-w-0 flex-1 border-0 bg-surface-500/15 px-1.5 text-xs focus:ring-0"
												aria-label="Rename snippet"
												bind:value={renameText}
												on:keydown={(e) => e.key === "Escape" && cancelRename()}
											/>
											<button type="submit" class="dock-icon-btn inline-flex h-6 w-6 flex-none items-center justify-center hover:bg-surface-500/20" aria-label="Save name">
												<Check size={13} aria-hidden="true" />
											</button>
											<button type="button" class="dock-icon-btn inline-flex h-6 w-6 flex-none items-center justify-center hover:bg-surface-500/20" aria-label="Cancel rename" on:click={cancelRename}>
												<X size={13} aria-hidden="true" />
											</button>
										</form>
									{:else}
										<button
											type="button"
											aria-current={isPicked ? "true" : undefined}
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
												<span class="h-2 w-2 flex-none rounded-full bg-success-500" title="Attached Bench hook" aria-hidden="true"></span>
												<span class="sr-only">Attached</span>
											{:else if pending}
												<span class="h-2 w-2 flex-none rounded-full bg-warning-500" title="Pending trust" aria-hidden="true"></span>
												<span class="sr-only">Pending trust</span>
											{/if}
											<span class="min-w-0 flex-1 truncate font-medium">{snippet.name}</span>
											{#if dirty}
												<span class="flex-none text-2xs text-primary-500" title="Unsaved changes" aria-hidden="true">●</span>
												<span class="sr-only">Unsaved</span>
											{/if}
										</button>
										<div class="flex flex-none items-center gap-0.5 {$phoneWidth || isPicked ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}">
											<button
												type="button"
												class="dock-icon-btn inline-flex h-6 w-6 items-center justify-center text-dim-70 hover:bg-surface-500/20 hover:text-current"
												title="Rename snippet"
												aria-label="Rename {snippet.name}"
												on:click={(e) => startRename(snippet, e)}
											>
												<Pencil size={12} aria-hidden="true" />
											</button>
											<button
												type="button"
												class="dock-icon-btn inline-flex h-6 w-6 items-center justify-center text-dim-70 hover:bg-surface-500/20 hover:text-current"
												title={snippet.scope === "library" ? "Copy to project" : "Copy to library"}
												aria-label={snippet.scope === "library" ? `Copy ${snippet.name} to project` : `Copy ${snippet.name} to library`}
												on:click={(e) => copyBetweenScopes(snippet, e)}
											>
												<Copy size={12} aria-hidden="true" />
											</button>
											<button
												type="button"
												class="dock-icon-btn inline-flex h-6 w-6 items-center justify-center text-dim-70 hover:bg-error-500/20 hover:text-error-600 dark:hover:text-error-400"
												title="Delete snippet"
												aria-label="Delete {snippet.name}"
												on:click={(e) => confirmDelete(snippet, e)}
											>
												<Trash2 size={12} aria-hidden="true" />
											</button>
										</div>
									{/if}
								</li>
							{/each}
						</ul>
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
		<!-- Rigs Mode Dock -->
		<div class="flex min-h-0 flex-1 flex-col overflow-hidden">
			<!-- Project rigs list -->
			<div class="{$phoneWidth ? 'min-h-0 flex-1' : 'max-h-[42%] flex-none border-b border-surface-500/30'} overflow-y-auto overflow-x-hidden overscroll-contain">
				<div class="flex min-h-[1.75rem] items-center justify-between bg-surface-100/70 px-3 dark:bg-surface-800/70">
					<span class="text-3xs font-bold uppercase tracking-wider tabular-nums text-dim-60">
						Project rigs ({shownRigs.length})
					</span>
					<button
						type="button"
						class="dock-compact-btn inline-flex h-5 items-center gap-0.5 px-1 text-3xs font-semibold text-dim-70 hover:bg-surface-500/15 hover:text-current"
						title="New Rig"
						aria-label="New Rig"
						data-testid="workshop-dock-new-rig"
						on:click={() => {
							if ($phoneWidth) dock?.collapse();
							onNewRig();
						}}
					>
						<Plus size={11} aria-hidden="true" />Rig
					</button>
				</div>

				{#if shownRigs.length}
					<div role="listbox" aria-label="Project rigs">
						{#each shownRigs as rig (rig.id)}
							{@const status = STATUS[rig.status] ?? STATUS.disabled}
							{@const picked = rig.id === selectedRig?.id}
							{@const dirty = rigDirtyIds.has(rig.id)}
							<button
								type="button"
								role="option"
								aria-selected={picked}
								data-dock-pick
								class="flex w-full items-center gap-2 border-b border-surface-500/15 border-l-[3px] px-3 py-1.5 text-left text-xs {picked
									? 'border-l-primary-500 bg-primary-500/15'
									: 'border-l-transparent hover:bg-surface-500/10'}"
								on:click={() => workshopRigsStore.selectRig(rig.id)}
							>
								<span class="h-2 w-2 flex-none rounded-full {status.dot}" title={status.label} aria-hidden="true"></span>
								<div class="min-w-0 flex-1">
									<div class="flex items-center gap-1">
										<span class="truncate font-semibold">{rig.name}</span>
										{#if dirty}
											<span class="flex-none text-2xs text-primary-500" title="Unsaved edits" aria-hidden="true">●</span>
											<span class="sr-only">Unsaved</span>
										{/if}
									</div>
									<div class="truncate font-mono text-3xs text-dim-60">{rig.packageId} · {rig.version}</div>
								</div>
							</button>
						{/each}
					</div>
				{:else if $extensionsStore.loaded}
					<p class="p-4 text-center text-xs text-dim-60">
						{rigSearch ? "No matching rigs" : "No rigs yet"}
					</p>
				{/if}
			</div>

			{#if !$phoneWidth && selectedRig}
				<!-- Desktop Package File Tree -->
				<div class="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="workshop-file-tree">
					<div class="flex min-h-[1.75rem] flex-none items-center justify-between border-b border-surface-500/20 bg-surface-100/70 px-3 dark:bg-surface-800/70">
						<span class="text-3xs font-bold uppercase tracking-wider tabular-nums text-dim-60">
							Package files ({rigOrderedPaths.length})
						</span>
						<div class="flex items-center gap-1">
							<button
								type="button"
								class="dock-compact-btn inline-flex h-5 items-center gap-0.5 px-1 text-3xs font-semibold text-dim-70 hover:bg-surface-500/15 hover:text-current"
								title="New file (hooks.lua, routes.lua, lib/*.lua, assets/*)"
								aria-label="New file"
								data-testid="workshop-new-file-btn"
								on:click={openCreateFile}
							>
								<Plus size={11} aria-hidden="true" />File
							</button>
							<button
								type="button"
								class="dock-compact-btn inline-flex h-5 items-center gap-0.5 px-1 text-3xs font-semibold text-dim-70 hover:bg-surface-500/15 hover:text-current"
								title="Upload binary or text asset into assets/"
								aria-label="Upload asset"
								data-testid="workshop-upload-asset-btn"
								on:click={uploadRigAsset}
							>
								<Upload size={11} aria-hidden="true" />Asset
							</button>
						</div>
					</div>

					{#if creatingFile}
						<form
							class="flex-none space-y-1.5 border-b border-surface-500/30 bg-surface-100 p-2.5 text-xs dark:bg-surface-800"
							on:submit|preventDefault={submitCreateFile}
							data-testid="workshop-new-file-form"
						>
							<input
								bind:this={newFileInput}
								type="text"
								name="newFilePath"
								autocomplete="off"
								spellcheck="false"
								autocapitalize="off"
								class="field-focus h-7 w-full border-0 bg-surface-500/10 px-2 font-mono text-2xs focus:ring-0"
								placeholder="lib/util.lua or assets/app.css…"
								aria-label="New file path"
								bind:value={newFilePath}
								on:input={() => (newFileError = "")}
								on:keydown={(e) => e.key === "Escape" && (creatingFile = false)}
							/>
							{#if newFileError}
								<p class="text-3xs text-error-600 dark:text-error-400" role="alert">{newFileError}</p>
							{/if}
							<div class="flex justify-end gap-1.5">
								<button type="button" class="btn btn-sm h-6 px-2 text-2xs {neutral}" on:click={() => (creatingFile = false)}>Cancel</button>
								<button type="submit" class="btn btn-sm h-6 px-2 text-2xs {primary}">Add</button>
							</div>
						</form>
					{/if}

					<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
						{#if rigSession?.loading}
							<p class="px-3 py-3 text-2xs text-dim-50" role="status">Loading files…</p>
						{:else if rigOrderedPaths.length}
							<ul aria-label="Rig package files">
								{#each rigOrderedPaths as path (path)}
									{@const entry = rigSession?.files?.[path]}
									{@const picked = path === rigActiveFile}
									{@const dirty = rigDirtyPaths.has(path)}
									{@const ro = isReadOnlyFile(path, rigSession?.readonlyFiles)}
									{@const protectedFile = isProtectedFile(path)}
									{@const canMutate = !ro && !protectedFile}
									{@const Icon = fileIcon(path, entry)}
									<li
										class="group flex items-center gap-1 border-b border-surface-500/10 border-l-[3px] px-2.5 py-1 text-xs {picked
											? 'border-l-primary-500 bg-primary-500/15'
											: 'border-l-transparent hover:bg-surface-500/10'}"
									>
										{#if renamingFile === path}
											<form class="flex min-w-0 flex-1 flex-col gap-1" on:submit|preventDefault={() => commitRenameFile(path)}>
												<div class="flex items-center gap-1">
													<input
														bind:this={renameFileInput}
														type="text"
														name="renameFilePath"
														autocomplete="off"
														spellcheck="false"
														autocapitalize="off"
														class="field-focus h-6 min-w-0 flex-1 border-0 bg-surface-500/15 px-1.5 font-mono text-2xs focus:ring-0"
														aria-label="Rename file"
														bind:value={renameFileText}
														on:input={() => (renameFileError = "")}
														on:keydown={(e) => e.key === "Escape" && cancelRenameFile()}
													/>
													<button type="submit" class="dock-icon-btn inline-flex h-6 w-6 flex-none items-center justify-center hover:bg-surface-500/20" aria-label="Save path">
														<Check size={12} aria-hidden="true" />
													</button>
													<button type="button" class="dock-icon-btn inline-flex h-6 w-6 flex-none items-center justify-center hover:bg-surface-500/20" aria-label="Cancel rename" on:click={cancelRenameFile}>
														<X size={12} aria-hidden="true" />
													</button>
												</div>
												{#if renameFileError}
													<p class="text-3xs text-error-600 dark:text-error-400" role="alert">{renameFileError}</p>
												{/if}
											</form>
										{:else}
											<button
												type="button"
												aria-current={picked ? "true" : undefined}
												class="flex min-w-0 flex-1 items-center gap-1.5 text-left"
												title={path}
												on:click={() => workshopRigsStore.selectFile(selectedRig.id, path)}
											>
												<Icon size={12} class="flex-none text-dim-60" aria-hidden="true" />
												<span class="min-w-0 flex-1 truncate font-mono text-2xs {ro ? 'text-dim-60' : ''}">{path}</span>
												{#if dirty}
													<span class="flex-none text-2xs text-primary-500" title="Unsaved changes" aria-hidden="true">●</span>
													<span class="sr-only">Unsaved</span>
												{/if}
											</button>
											{#if canMutate}
												<div class="flex flex-none items-center gap-0.5 {picked ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}">
													<button
														type="button"
														class="dock-icon-btn inline-flex h-5 w-5 items-center justify-center text-dim-70 hover:bg-surface-500/20 hover:text-current"
														title="Rename {path}"
														aria-label="Rename {path}"
														on:click={(e) => startRenameFile(path, e)}
													>
														<Pencil size={11} aria-hidden="true" />
													</button>
													<button
														type="button"
														class="dock-icon-btn inline-flex h-5 w-5 items-center justify-center text-dim-70 hover:bg-error-500/20 hover:text-error-600 dark:hover:text-error-400"
														title="Delete {path}"
														aria-label="Delete {path}"
														on:click={(e) => confirmDeleteFile(path, e)}
													>
														<Trash2 size={11} aria-hidden="true" />
													</button>
												</div>
											{/if}
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				</div>
			{/if}

			{#if !$mobile}
				<!-- Desktop / Server Rigs Dock Footer: marasi-rig-ui Agent Skill -->
				<div
					class="mt-auto flex flex-none items-center justify-between gap-2 border-t border-surface-500/30 bg-surface-100 px-3 py-2 dark:bg-surface-800"
					data-testid="workshop-rigs-skill"
				>
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5">
							<Sparkles size={12} class="flex-none text-dim-60" aria-hidden="true" />
							<span class="truncate font-mono text-2xs font-semibold" translate="no">{RIG_SKILL_NAME}</span>
						</div>
						<div class="mt-0.5 flex items-center gap-1.5 text-3xs text-dim-60">
							<span class="h-1.5 w-1.5 flex-none rounded-full {skillMeta.dot}" aria-hidden="true"></span>
							<span class="truncate">{$rigSkillStore.loaded ? skillMeta.shortLabel : "Agent skill"}</span>
						</div>
					</div>
					<button
						type="button"
						class="btn btn-sm flex-none {neutral}"
						data-testid="workshop-rigs-skill-btn"
						on:click={openRigSkillModal}
					>
						{skillBtnLabel}
					</button>
				</div>
			{/if}

			{#if $phoneWidth && selectedRig}
				<!-- Mobile Rigs Dock Footer: Add to library & Export .marasi-rig -->
				<div class="flex-none space-y-1.5 border-t border-surface-500/30 bg-surface-100 p-3 dark:bg-surface-800" data-testid="workshop-mobile-rig-actions">
					<div class="truncate text-3xs font-bold uppercase tracking-wider text-dim-60">Selected: {selectedRig.name}</div>
					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							class="btn btn-sm flex-1 {neutral}"
							disabled={addingLibrary}
							on:click={handleAddRigToLibrary}
						>
							<BookmarkPlus size={13} class="mr-1" aria-hidden="true" />
							{#if addingLibrary}
								{selectedRig.libraryVersion ? "Updating…" : "Adding…"}
							{:else}
								{selectedRig.libraryVersion ? "Update library" : "Add to library"}
							{/if}
						</button>
						<button
							type="button"
							class="btn btn-sm flex-1 {neutral}"
							disabled={exportingRig}
							on:click={handleExportRig}
						>
							<Download size={13} class="mr-1" aria-hidden="true" />
							{exportingRig ? "Exporting…" : "Export"}
						</button>
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	:global(html.mobile) .dock-mode-btn,
	:global(html.mobile) .dock-compact-btn {
		min-height: 2.25rem;
	}
	:global(html.mobile) .dock-icon-btn {
		min-width: 2.25rem;
		min-height: 2.25rem;
	}
</style>
