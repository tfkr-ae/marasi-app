<script context="module">
	// Which templates are expanded survives page visits within a session; a
	// project switch clears it.
	let savedExpanded = { version: null, ids: new Set() };
</script>

<script>
	// The Armory dock: a filter box and the templates as a tree, each
	// expanding into its runs with their status. Clicking a template selects
	// it; clicking a run selects its template and the run.
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import {
		ChevronDown,
		ChevronRight,
		ChevronsDownUp,
		ChevronsUpDown,
		CircleStop,
		FileText,
		Pause,
		Play,
		Plus,
		RefreshCw,
		Rocket,
		Trash2,
	} from "lucide-svelte";
	import Dock from "../dock/Dock.svelte";
	import DockHeader from "../dock/DockHeader.svelte";
	import { ARMORY_DOCK, reveal } from "../dock/dock.js";
	import RunStatus from "./RunStatus.svelte";
	import { activeRunsText } from "./armoryBadge.js";
	import { isActiveRun } from "../../stores/armoryApi.js";

	/** The templates that match the filter. */
	export let templates = [];
	export let runsByTemplate = {};
	// Active runs (in progress or paused) per template id, and the paused
	// ones, from the store's active set.
	export let runningByTemplate = {};
	export let pausedByTemplate = {};
	export let selectedTemplateId = null;
	export let selectedRunId = null;
	export let search = "";
	/** Changes on a project switch, which collapses every template. */
	export let projectStateVersion = 0;
	export let onSelectTemplate = (template) => {};
	export let onSelectRun = (template, run) => {};
	/** A template opened whose runs have not loaded yet. */
	export let onExpand = (template) => {};
	export let onCreate = () => {};
	export let onRefresh = () => {};
	export let onStartRun = (run) => {};
	export let onCancelRun = (run) => {};
	export let onPauseRun = (run) => {};
	export let onResumeRun = (run) => {};
	export let onDeleteRun = (run) => {};

	// Its width and collapsed state outlast a restart (lib/workspaceLayout.js).
	const dockState = layoutAreas.armory_dock;

	let dock;
	let searchInput;
	export function toggleDock() {
		dock?.toggle();
	}
	/** Takes a swipe another pane hands over (Dock's pullHandoff). */
	export const pullHandoff = {
		move: (gesture) => dock?.pullHandoff.move(gesture) ?? false,
		end: (gesture) => dock?.pullHandoff.end(gesture),
		cancel: () => dock?.pullHandoff.cancel(),
	};
	let expanded = savedExpanded.version === projectStateVersion ? savedExpanded.ids : new Set();
	let expandedVersion = projectStateVersion;
	$: if (projectStateVersion !== expandedVersion) {
		expandedVersion = projectStateVersion;
		expanded = new Set();
	}
	$: savedExpanded = { version: expandedVersion, ids: expanded };

	// The selected template opens once when it is selected; it can then be
	// closed.
	let openedFor = selectedTemplateId;
	$: if (selectedTemplateId !== openedFor) {
		openedFor = selectedTemplateId;
		if (selectedTemplateId && !expanded.has(selectedTemplateId)) {
			expanded = new Set(expanded).add(selectedTemplateId);
		}
	}

	$: query = search.trim();

	function expandAll() {
		for (const template of templates) if (!runsByTemplate[template.ID]) onExpand(template);
		expanded = new Set(templates.map((template) => template.ID));
	}

	function toggle(template) {
		const next = new Set(expanded);
		if (next.has(template.ID)) next.delete(template.ID);
		else {
			next.add(template.ID);
			if (!runsByTemplate[template.ID]) onExpand(template);
		}
		expanded = next;
	}
</script>

<Dock
	bind:this={dock}
	state={dockState}
	limits={ARMORY_DOCK}
	stripLabel="Templates"
	expandLabel="Show templates"
	searchLabel="Search templates"
	{searchInput}
>

	<div class="flex h-full min-h-0 flex-col">
		<DockHeader
			title="Templates"
			count={templates.length}
			searchValue={search}
			searchPlaceholder="Search templates"
			onSearch={(value) => (search = value)}
			bind:searchInput
			actions={[{ label: "New template", ariaLabel: "Create template", icon: Plus, compact: true, onClick: onCreate }]}
			tools={[
				{ label: "Refresh runs", icon: RefreshCw, disabled: !selectedTemplateId, onClick: onRefresh },
				{ label: "Expand all", icon: ChevronsUpDown, disabled: !templates.length, onClick: expandAll },
				{ label: "Collapse all", icon: ChevronsDownUp, disabled: !templates.length, onClick: () => (expanded = new Set()) },
			]}
		/>
		<div class="min-h-0 flex-1 overflow-auto" role="tree" aria-label="Templates">
			{#if templates.length === 0}
				<p class="p-4 text-center text-xs opacity-60">
					{query ? "No matching templates" : "No templates yet"}
				</p>
			{/if}
			{#each templates as template (template.ID)}
				{@const open = expanded.has(template.ID)}
				{@const runs = runsByTemplate[template.ID]}
				{@const selected = template.ID === selectedTemplateId}
				<!-- svelte-ignore a11y-click-events-have-key-events a11y-interactive-supports-focus -->
				<div
					role="treeitem"
					aria-selected={selected}
					aria-expanded={open}
					aria-current={selected}
					class="relative flex cursor-default select-none items-center gap-1.5 border-b border-surface-500/20 px-2 py-1.5 text-2xs {selected
						? 'bg-primary-500/10'
						: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
					title={template.Description || template.Name}
					use:reveal={selected}
					on:click={() => onSelectTemplate(template)}
					on:dblclick={() => toggle(template)}
				>
					<button
						class="flex-none opacity-70 hover:opacity-100"
						aria-label={open ? "Collapse" : "Expand"}
						on:click|stopPropagation={() => toggle(template)}
						on:dblclick|stopPropagation
					>
						{#if open}<ChevronDown size={12} />{:else}<ChevronRight size={12} />{/if}
					</button>
					<FileText size={12} class="flex-none opacity-60" />
					<span class="min-w-0 flex-1 truncate font-semibold">{template.Name}</span>
					{#if template.Framing}
						<span
							class="flex-none bg-surface-200 px-1 py-px font-mono text-3xs leading-none dark:bg-surface-700"
							data-testid="armory-template-framing"
							title="Message framing: {template.Framing}">{template.Framing}</span
						>
					{/if}
					{#if runningByTemplate[template.ID]}
						<span
							class="badge variant-filled-primary flex-none px-1 py-px text-3xs leading-none"
							data-testid="armory-template-running"
							title={activeRunsText(runningByTemplate[template.ID], pausedByTemplate[template.ID] ?? 0)}
							>{runningByTemplate[template.ID]}</span
						>
					{/if}
					{#if runs}<span class="flex-none text-3xs opacity-60">{runs.length}</span>{/if}
				</div>
				{#if open}
					<div class="relative" role="group">
						<span class="absolute bottom-0 left-[13px] top-0 w-px bg-surface-500/30"></span>
						{#if runs && runs.length === 0}
							<p class="py-1 pl-7 text-3xs opacity-50">No runs</p>
						{/if}
						{#each runs ?? [] as run (run.ID)}
							{@const current = selected && run.ID === selectedRunId}
							<!-- svelte-ignore a11y-click-events-have-key-events a11y-interactive-supports-focus -->
							<div
								role="treeitem"
								aria-selected={current}
								data-dock-pick
								aria-current={current}
								class="group relative flex cursor-default select-none items-center gap-2 py-[3px] pl-7 pr-2 font-mono text-2xs {current
									? 'bg-primary-500/20'
									: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
								title="{run.MaxConcurrent} workers · {new Date(run.CreatedAt).toLocaleString()}"
								use:reveal={current}
								on:click={() => onSelectRun(template, run)}
							>
								{#if current}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
								<span class="min-w-0 flex-1 truncate capitalize">{run.AttackType}</span>
								<span class="flex-none items-center gap-1.5 {current ? 'flex' : 'hidden group-hover:flex'}">
									{#if run.Status === "draft"}
										<button
											class="opacity-70 hover:opacity-100"
											title="Start run"
											aria-label="Start run"
											on:click|stopPropagation={() => onStartRun(run)}><Rocket size={12} /></button
										>
									{:else if isActiveRun(run)}
										{#if run.Status === "paused"}
											<button
												class="opacity-70 hover:opacity-100"
												title="Resume run"
												aria-label="Resume run"
												on:click|stopPropagation={() => onResumeRun(run)}><Play size={12} /></button
											>
										{:else}
											<button
												class="opacity-70 hover:opacity-100"
												title="Pause run"
												aria-label="Pause run"
												on:click|stopPropagation={() => onPauseRun(run)}><Pause size={12} /></button
											>
										{/if}
										<button
											class="opacity-70 hover:opacity-100"
											title="Cancel run"
											aria-label="Cancel run"
											on:click|stopPropagation={() => onCancelRun(run)}><CircleStop size={12} /></button
										>
									{/if}
									{#if !isActiveRun(run)}
										<button
											class="opacity-70 hover:opacity-100"
											title="Delete run"
											aria-label="Delete run"
											on:click|stopPropagation={() => onDeleteRun(run)}><Trash2 size={12} /></button
										>
									{/if}
								</span>
								<RunStatus status={run.Status} />
							</div>
						{/each}
					</div>
				{/if}
			{/each}
		</div>
	</div>
</Dock>
