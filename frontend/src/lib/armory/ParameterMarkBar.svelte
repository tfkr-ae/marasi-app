<script>
	// Content-aware square-edged Mark split-button ribbon above Armory's
	// TemplateEditor: shows only parameter categories present in the template
	// (plus `+ All values` and `Clear`). Clicking a category's primary button
	// additively wraps unmarked parameters in `@@...@@`; clicking its `▾` opens
	// a focused square popover to toggle individual parameters or switch
	// between `Values` and `Keys` / `Attrs`.
	import { onDestroy } from "svelte";
	import { Check, ChevronDown, Eraser, Plus } from "lucide-svelte";
	import { pageSheet } from "../overlayIsolation.js";
	import { buildSplitGroups } from "./templateParameters.js";

	export let analysis = { categories: [], params: [], positions: [], bodyFormat: null };
	export let onAdd = () => {};
	export let onToggle = () => {};
	export let onClear = () => {};
	export let onHover = () => {};
	/** Optional phone bottom-sheet handler: receives `group` when `▾` is clicked. */
	export let onOpenGroup = null;
	/** Optional id of the group currently open in an external bottom sheet (for aria-expanded). */
	export let activeGroupId = null;

	const POPOVER_WIDTH = 264;

	let openGroupId = null;
	let popoverStyle = "";
	let triggerEls = {};
	let groupSubMode = {};

	$: splitGroups = buildSplitGroups(analysis.categories || []);
	$: allValueParams = (analysis.categories || []).filter((c) => c.isValue).flatMap((c) => c.items);
	$: unmarkedAllValues = allValueParams.filter((p) => !p.marked);
	$: markerCount = (analysis.positions || []).filter((p) => p.kind === "marker").length;
	$: activeGroup = splitGroups.find((g) => g.id === openGroupId) ?? null;
	$: if (onOpenGroup && openGroupId) closePopover(false);
	$: if (openGroupId && !activeGroup) closePopover(false);
	$: shownCategory = activeGroup ? activeCatForGroup(activeGroup) : null;
	$: shownUnmarkedCount = shownCategory ? shownCategory.items.filter((p) => !p.marked).length : 0;

	function activeCatForGroup(group) {
		if (!group.secondary) return group.primary;
		return groupSubMode[group.id] === "secondary" ? group.secondary : group.primary;
	}

	function shortVal(v) {
		if (v === "") return "(empty)";
		return v.length > 24 ? `${v.slice(0, 24)}…` : v;
	}

	function positionPopover(groupId) {
		const el = triggerEls[groupId];
		if (!el || typeof window === "undefined") return;
		const rect = el.getBoundingClientRect();
		const width = Math.min(POPOVER_WIDTH, Math.max(200, window.innerWidth - 16));
		const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
		const top = Math.min(rect.bottom + 4, Math.max(8, window.innerHeight - 240));
		popoverStyle = `left:${left}px;top:${top}px;width:${width}px;`;
	}

	function toggleGroupMenu(group) {
		if (onOpenGroup) {
			onHover([]);
			onOpenGroup(group);
			return;
		}
		if (openGroupId === group.id) {
			closePopover(false);
			return;
		}
		openGroupId = group.id;
		positionPopover(group.id);
	}

	function closePopover(returnFocus = false) {
		const prevId = openGroupId;
		openGroupId = null;
		onHover([]);
		if (returnFocus && prevId) triggerEls[prevId]?.focus?.();
	}

	function handleWindowKeydown(event) {
		if (event.key === "Escape" && openGroupId) {
			event.preventDefault();
			event.stopPropagation();
			closePopover(true);
		}
	}

	function handleWindowChange() {
		if (openGroupId) positionPopover(openGroupId);
	}

	function hoverParams(params, preferAdd) {
		const unmarked = preferAdd ? params.filter((p) => !p.marked) : [];
		const list = unmarked.length > 0 ? unmarked : params;
		onHover(
			list.map((p) => ({
				from: p.marked ? p.from : p.rawFrom,
				to: p.marked ? p.to : p.rawTo,
				kind: unmarked.length > 0 ? "add" : "focus",
			})),
		);
	}

	function hoverParam(param) {
		onHover([
			{
				from: param.marked ? param.from : param.rawFrom,
				to: param.marked ? param.to : param.rawTo,
				kind: param.marked ? "focus" : "add",
			},
		]);
	}

	onDestroy(() => {
		onHover([]);
	});
</script>

<svelte:window
	on:click={() => openGroupId && closePopover(false)}
	on:keydown={handleWindowKeydown}
	on:resize={handleWindowChange}
/>

{#if splitGroups.length > 0 || markerCount > 0}
	<div
		data-horizontal-scroll
		data-testid="armory-mark-bar"
		class="flex flex-none items-center gap-1.5 border-b border-surface-500/25 bg-surface-100/70 px-3 py-1.5 text-xs dark:bg-surface-900/70 {onOpenGroup
			? 'flex-nowrap overflow-x-auto'
			: 'flex-wrap'}"
	>
		<span class="flex-none text-3xs font-bold uppercase tracking-wide text-dim-55">Mark:</span>

		{#if allValueParams.length > 0}
			<button
				type="button"
				data-testid="mark-all-values"
				class="inline-flex h-6 flex-none items-center gap-1 border border-primary-500/45 bg-primary-500/15 px-2 text-2xs font-semibold text-primary-700 hover:bg-primary-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:border-surface-500/25 disabled:bg-surface-200/40 disabled:text-dim-45 dark:text-primary-300 dark:disabled:bg-surface-800/40"
				disabled={unmarkedAllValues.length === 0}
				title="Wrap all unmarked query, cookie, and body values in @@...@@"
				on:mouseenter={() => hoverParams(allValueParams, true)}
				on:mouseleave={() => onHover([])}
				on:focus={() => hoverParams(allValueParams, true)}
				on:blur={() => onHover([])}
				on:click={() => {
					onAdd(allValueParams);
					onHover([]);
				}}
			>
				<Plus size={11} />
				<span>All values</span>
				<span class="tabular-nums text-dim-75">{unmarkedAllValues.length}</span>
			</button>
		{/if}

		{#each splitGroups as group (group.id)}
			{@const marked = group.primary.items.filter((i) => i.marked).length}
			{@const total = group.primary.items.length}
			<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
			<div class="inline-flex flex-none" on:click|stopPropagation>
				<div
					class="inline-flex h-6 items-center border text-2xs {marked > 0
						? 'border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-200'
						: 'border-surface-500/35 bg-surface-50 dark:bg-surface-800'}"
				>
					<button
						type="button"
						data-testid="mark-group-{group.id}"
						class="flex h-full items-center gap-1 px-2 font-medium hover:bg-surface-200/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-700/70"
						title="Mark all {group.primary.label.toLowerCase()}"
						on:mouseenter={() => hoverParams(group.primary.items, true)}
						on:mouseleave={() => onHover([])}
						on:focus={() => hoverParams(group.primary.items, true)}
						on:blur={() => onHover([])}
						on:click={() => {
							onAdd(group.primary.items);
							onHover([]);
						}}
					>
						<span>{group.label}</span>
						<span class="tabular-nums text-dim-70">{marked > 0 ? `${marked}/${total}` : total}</span>
					</button>
					<button
						type="button"
						bind:this={triggerEls[group.id]}
						data-testid="mark-group-menu-{group.id}"
						class="flex h-full items-center border-l border-surface-500/25 px-1.5 hover:bg-surface-200/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-700/70"
						aria-label="Pick specific {group.label.toLowerCase()}"
						aria-haspopup="dialog"
						aria-expanded={openGroupId === group.id || activeGroupId === group.id}
						title="Pick specific {group.label.toLowerCase()}"
						on:click={() => toggleGroupMenu(group)}
					>
						<ChevronDown size={11} />
					</button>
				</div>
			</div>
		{/each}

		{#if markerCount > 0}
			<button
				type="button"
				data-testid="mark-clear"
				class="ml-auto inline-flex h-6 flex-none items-center gap-1 border border-error-500/35 px-2 text-2xs font-medium text-error-600 hover:bg-error-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:text-error-400"
				title="Remove all @@...@@ markers back to their fallback values"
				on:click={() => {
					closePopover(false);
					onClear();
				}}
			>
				<Eraser size={11} />
				<span>Clear</span>
			</button>
		{/if}
	</div>
{/if}

{#if activeGroup && shownCategory}
	<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
	<div
		role="dialog"
		aria-label="{activeGroup.label} parameters"
		data-testid="mark-group-popover"
		use:pageSheet={() => closePopover(false)}
		class="fixed z-50 border border-surface-500/40 bg-surface-50 shadow-xl dark:bg-surface-800"
		style={popoverStyle}
		on:click|stopPropagation
	>
		<div class="flex items-center justify-between gap-2 border-b border-surface-500/25 px-2.5 py-1.5">
			<span class="text-xs font-bold">{activeGroup.label}</span>
			{#if activeGroup.secondary}
				<div class="inline-flex border border-surface-500/35 text-3xs">
					<button
						type="button"
						class="px-1.5 py-0.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 {groupSubMode[activeGroup.id] !== 'secondary'
							? 'bg-primary-500 text-white'
							: 'text-dim-70 hover:bg-surface-200 dark:hover:bg-surface-700'}"
						on:click={() => (groupSubMode = { ...groupSubMode, [activeGroup.id]: "primary" })}
					>
						{activeGroup.primaryTab}
					</button>
					<button
						type="button"
						class="border-l border-surface-500/35 px-1.5 py-0.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 {groupSubMode[activeGroup.id] === 'secondary'
							? 'bg-primary-500 text-white'
							: 'text-dim-70 hover:bg-surface-200 dark:hover:bg-surface-700'}"
						on:click={() => (groupSubMode = { ...groupSubMode, [activeGroup.id]: "secondary" })}
					>
						{activeGroup.secondaryTab}
					</button>
				</div>
			{/if}
		</div>

		<div class="max-h-60 overflow-y-auto p-1">
			{#each shownCategory.items as param (param.id)}
				<button
					type="button"
					class="flex w-full items-center gap-2 px-2 py-1 text-left text-xs hover:bg-surface-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-700"
					on:mouseenter={() => hoverParam(param)}
					on:mouseleave={() => onHover([])}
					on:focus={() => hoverParam(param)}
					on:blur={() => onHover([])}
					on:click={() => onToggle(param)}
				>
					<span
						class="flex h-3.5 w-3.5 flex-none items-center justify-center border {param.marked
							? 'border-amber-500 bg-amber-500 text-white'
							: 'border-surface-500/45'}"
					>
						{#if param.marked}<Check size={10} />{/if}
					</span>
					<span class="min-w-0 flex-1 truncate font-mono">{param.name}</span>
					{#if param.positionIndex !== null}
						<span class="flex-none bg-amber-500/20 px-1 font-mono text-3xs tabular-nums text-amber-700 dark:text-amber-300">
							#{param.positionIndex}
						</span>
					{/if}
					<span class="max-w-[5.5rem] truncate font-mono text-2xs text-dim-55">{shortVal(param.value)}</span>
				</button>
			{/each}
		</div>

		<div class="flex items-center justify-between border-t border-surface-500/25 px-2.5 py-1.5 text-2xs">
			<button
				type="button"
				class="font-medium text-primary-600 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:text-dim-45 disabled:no-underline dark:text-primary-400"
				disabled={shownUnmarkedCount === 0}
				on:click={() => {
					onAdd(shownCategory.items);
					onHover([]);
				}}
			>
				Mark all ({shownCategory.items.length})
			</button>
			<button
				type="button"
				class="text-dim-60 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:text-surface-50"
				on:click={() => closePopover(true)}
			>
				Done
			</button>
		</div>
	</div>
{/if}
