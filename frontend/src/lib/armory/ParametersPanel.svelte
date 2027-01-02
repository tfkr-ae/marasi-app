<script>
	// Searchable, category-grouped parameter checklist for the Armory inspector.
	// Displays all detected parameters in the current request template, lets the
	// researcher filter by name/category/value, hover to preview spans in
	// TemplateEditor, toggle individual `@@...@@` markers, batch-mark values or
	// categories, and jump straight to Run & Wordlists.
	import { onDestroy } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, ChevronDown, ChevronRight, Eraser, Play, Search, X } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { filterParameterCategories } from "./templateParameters.js";

	export let templateId = null;
	export let analysis = { categories: [], params: [], positions: [], bodyFormat: null };
	export let onAdd = () => {};
	export let onToggle = () => {};
	export let onClear = () => {};
	export let onHover = () => {};
	export let onConfigureRun = () => {};

	let paramFilter = "";
	let collapsedGroups = new Set();

	$: templateId, ((paramFilter = ""), (collapsedGroups = new Set()));
	$: primary = primaryVariant($modeCurrent);
	$: categories = analysis.categories || [];
	$: positions = analysis.positions || [];
	$: markerCount = positions.filter((p) => p.kind === "marker").length;
	$: allValueParams = categories.filter((c) => c.isValue).flatMap((c) => c.items);
	$: unmarkedAllValues = allValueParams.filter((p) => !p.marked);
	$: fq = paramFilter.trim();
	$: filteredCategories = filterParameterCategories(categories, paramFilter);

	function shortVal(v) {
		if (v === "") return "(empty)";
		return v.length > 28 ? `${v.slice(0, 28)}…` : v;
	}

	function toggleGroupCollapse(catId) {
		const next = new Set(collapsedGroups);
		if (next.has(catId)) next.delete(catId);
		else next.add(catId);
		collapsedGroups = next;
	}

	function hoverUnmarked(params) {
		const unmarked = params.filter((p) => !p.marked);
		if (unmarked.length === 0) {
			onHover([]);
			return;
		}
		onHover(unmarked.map((p) => ({ from: p.rawFrom, to: p.rawTo, kind: "add" })));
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

	function onFilterKeydown(event) {
		if (event.key === "Escape" && paramFilter) {
			event.preventDefault();
			event.stopPropagation();
			paramFilter = "";
		}
	}

	onDestroy(() => {
		onHover([]);
	});
</script>

<!-- Fills its parent (a flex column): search/actions top, checklist scrolls, footer pinned. -->
<div class="flex min-h-0 flex-1 flex-col" data-testid="armory-parameters-panel">
	<div class="flex-none space-y-2 border-b border-surface-500/25 p-2.5">
		<div class="field-box flex h-7 items-center gap-1.5 px-2 dark:border dark:border-surface-500/35 dark:bg-surface-900 dark:focus-within:ring-1 dark:focus-within:ring-primary-500/60">
			<Search size={12} class="flex-none text-dim-55" />
			<input
				bind:value={paramFilter}
				type="text"
				name="armory-param-filter"
				aria-label="Filter parameters"
				data-testid="armory-param-filter"
				autocomplete="off"
				autocorrect="off"
				autocapitalize="off"
				spellcheck="false"
				placeholder="Filter parameters (e.g. cookie, id, role)…"
				class="w-full border-0 bg-transparent p-0 text-xs outline-none ring-0 focus:ring-0"
				on:keydown={onFilterKeydown}
			/>
			{#if paramFilter}
				<button
					type="button"
					aria-label="Clear filter"
					data-testid="armory-param-filter-clear"
					class="flex-none text-dim-55 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:text-surface-50"
					on:click={() => (paramFilter = "")}
				>
					<X size={12} />
				</button>
			{/if}
		</div>

		<div class="flex flex-wrap items-center gap-1">
			<button
				type="button"
				data-testid="armory-params-add-all"
				class="border border-primary-500/45 bg-primary-500/15 px-2 py-0.5 text-2xs font-semibold text-primary-700 hover:bg-primary-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:border-surface-500/25 disabled:bg-surface-200/40 disabled:text-dim-45 dark:text-primary-300 dark:disabled:bg-surface-800/40"
				disabled={unmarkedAllValues.length === 0}
				title="Wrap all unmarked query, cookie, and body values in @@...@@"
				on:mouseenter={() => hoverUnmarked(allValueParams)}
				on:mouseleave={() => onHover([])}
				on:focus={() => hoverUnmarked(allValueParams)}
				on:blur={() => onHover([])}
				on:click={() => {
					onAdd(allValueParams);
					onHover([]);
				}}
			>
				+ All values (<span class="tabular-nums">{unmarkedAllValues.length}</span>)
			</button>

			{#if markerCount > 0}
				<button
					type="button"
					data-testid="armory-params-clear-all"
					class="ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 text-2xs font-medium text-error-600 hover:bg-error-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:text-error-400"
					title="Remove all @@...@@ markers back to their fallback values"
					on:click={() => {
						onHover([]);
						onClear();
					}}
				>
					<Eraser size={11} />
					<span>Clear all</span>
				</button>
			{/if}
		</div>
	</div>

	<div class="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
		{#if categories.length === 0}
			<p class="py-6 text-center text-xs text-dim-60">No parameters detected in this request.</p>
		{:else if filteredCategories.length === 0}
			<p class="py-6 text-center text-xs text-dim-60">No parameters match "{fq}".</p>
		{:else}
			{#each filteredCategories as cat (cat.id)}
				{@const markedCount = cat.items.filter((i) => i.marked).length}
				{@const unmarkedCount = cat.items.length - markedCount}
				{@const collapsed = collapsedGroups.has(cat.id) && !fq}
				<div class="border border-surface-500/25" data-testid="armory-param-group-{cat.id}">
					<div class="flex items-center justify-between gap-1 bg-surface-100/75 px-2 py-1 dark:bg-surface-900/65">
						<button
							type="button"
							aria-expanded={!collapsed}
							class="flex min-w-0 flex-1 items-center gap-1 text-left text-3xs font-bold uppercase tracking-wide text-dim-80 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:text-surface-50"
							on:click={() => toggleGroupCollapse(cat.id)}
						>
							{#if collapsed}<ChevronRight size={11} class="flex-none" />{:else}<ChevronDown size={11} class="flex-none" />{/if}
							<span class="truncate">{cat.label}</span>
							<span class="flex-none font-normal tabular-nums text-dim-65">({markedCount}/{cat.items.length})</span>
						</button>
						<button
							type="button"
							data-testid="armory-param-group-add-{cat.id}"
							class="flex-none px-1.5 py-0.5 text-2xs font-medium text-primary-600 hover:bg-primary-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:text-dim-45 disabled:hover:bg-transparent dark:text-primary-400"
							disabled={unmarkedCount === 0}
							on:mouseenter={() => hoverUnmarked(cat.items)}
							on:mouseleave={() => onHover([])}
							on:focus={() => hoverUnmarked(cat.items)}
							on:blur={() => onHover([])}
							on:click={() => {
								onAdd(cat.items);
								onHover([]);
							}}
						>
							Add all
						</button>
					</div>

					{#if !collapsed}
						<div class="divide-y divide-surface-500/15">
							{#each cat.items as param (param.id)}
								<button
									type="button"
									aria-pressed={param.marked}
									title="{param.name} = {param.value === '' ? '(empty)' : param.value}"
									class="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-surface-200/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-800/70"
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
									<span class="min-w-0 flex-1 truncate font-mono font-medium">{param.name}</span>
									<span class="max-w-[7rem] truncate font-mono text-2xs text-dim-55">{shortVal(param.value)}</span>
									{#if param.marked && param.positionIndex != null}
										<span class="flex-none bg-amber-500/20 px-1 font-mono text-3xs font-bold tabular-nums text-amber-700 dark:text-amber-300">
											#{param.positionIndex}
										</span>
									{/if}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		{/if}
	</div>

	<div class="flex flex-none items-center justify-between gap-2 border-t border-surface-500/30 bg-surface-50 px-3 py-2 dark:bg-surface-900">
		<span class="text-xs tabular-nums text-dim-70" data-testid="armory-params-position-count">
			{positions.length} payload {positions.length === 1 ? "position" : "positions"}
		</span>
		<button
			type="button"
			data-testid="armory-params-configure-run"
			class="btn btn-sm h-7 gap-1 px-2.5 text-xs {primary}"
			on:click={() => {
				onHover([]);
				onConfigureRun();
			}}
		>
			<span>Configure run</span>
			<Play size={11} />
		</button>
	</div>
</div>
