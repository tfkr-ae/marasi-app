<script>
	// Self-contained Retests tab panel for findings (shared by desktop
	// RecordTexts and the phone's Retests tab in LogbookRecord).
	// - Desktop: chronological list of collapsed summary cards for a quick
	//   glance; click any card to expand its note and linked requests.
	// - Mobile: secondary horizontal ribbon menu below the main phone tabs
	//   with swipePanes horizontal swiping between retests (nesting cleanly
	//   between RequestPair inside and LogbookRecord's main tabs outside).
	import { tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Plus } from "lucide-svelte";
	import { sortRetests } from "../../stores/logbookStore.js";
	import { primaryVariant } from "../launchpad/format.js";
	import { panesTakeSwipe, swipePanes, tabsTakeSwipe } from "../paneSwipe.js";
	import { phoneWidth } from "../platform.js";
	import { RETEST_BADGE } from "./retestColors.js";
	import RetestCard from "./RetestCard.svelte";
	import RetestForm from "./RetestForm.svelte";

	export let store;
	export let finding;
	export let width = 1200;

	let adding = false;
	let addSeq = 0;
	// Desktop: all cards start collapsed; newly created cards expand so the
	// tester can immediately link requests or inspect them.
	let expandedIds = new Set();
	// Mobile: active retest ID in the secondary ribbon and swipe pager.
	let activeId = null;
	let lastActiveIndex = 0;
	let ribbonEl;
	let ribbonBtns = {};

	$: primary = primaryVariant($modeCurrent);
	$: retests = sortRetests(finding?.Retests ?? []);

	// Keep the mobile active retest valid across loads, creates, and deletes.
	$: {
		if (!retests.length) {
			activeId = null;
			lastActiveIndex = 0;
		} else {
			const idx = retests.findIndex((r) => r.ID === activeId);
			if (idx >= 0) {
				lastActiveIndex = idx;
			} else {
				const fallback = Math.min(lastActiveIndex, retests.length - 1);
				activeId = retests[fallback].ID;
				lastActiveIndex = fallback;
			}
		}
	}
	$: activeIndex = Math.max(
		0,
		retests.findIndex((r) => r.ID === activeId),
	);
	// Scroll only the ribbon container itself — never scrollIntoView, which
	// would also scroll the outer overflow-hidden phone tab pager sideways.
	function scrollRibbonTo(id) {
		const btn = ribbonBtns[id];
		if (!ribbonEl || !btn) return;
		const left = btn.offsetLeft;
		const right = left + btn.offsetWidth;
		if (left < ribbonEl.scrollLeft) ribbonEl.scrollLeft = left;
		else if (right > ribbonEl.scrollLeft + ribbonEl.clientWidth) ribbonEl.scrollLeft = right - ribbonEl.clientWidth;
	}

	$: if ($phoneWidth && activeId && !adding) {
		const id = activeId;
		tick().then(() => scrollRibbonTo(id));
	}

	function startAdd() {
		addSeq += 1;
		adding = true;
	}

	function toggleRetest(id) {
		const next = new Set(expandedIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		expandedIds = next;
	}

	function expandRetest(id) {
		if (expandedIds.has(id)) return;
		const next = new Set(expandedIds);
		next.add(id);
		expandedIds = next;
	}

	function handleCreated(created) {
		adding = false;
		if (created?.ID) {
			expandRetest(created.ID);
			activeId = created.ID;
		}
	}

	function selectMobileRetest(id) {
		if (!id) return;
		adding = false;
		activeId = id;
	}

	function onRibbonKeydown(event, index) {
		if (!retests.length) return;
		let next = null;
		if (event.key === "ArrowRight") next = (index + 1) % retests.length;
		else if (event.key === "ArrowLeft") next = (index - 1 + retests.length) % retests.length;
		else if (event.key === "Home") next = 0;
		else if (event.key === "End") next = retests.length - 1;
		if (next === null) return;
		event.preventDefault();
		const target = retests[next];
		selectMobileRetest(target.ID);
		tick().then(() => ribbonBtns[target.ID]?.focus());
	}

	// Mobile swipe precedence inside LogbookRecord's main phone tabs:
	// RequestPair (innermost) -> RetestsSection (middle) -> LogbookRecord (outer).
	function retestTakes(dx, target) {
		if (adding || retests.length <= 1) return false;
		const at = target?.closest ? target : target?.parentElement;
		if (!at) return false;
		if (
			at.closest(
				".logbook-evidence-expanded, .logbook-artifact-inspect, .logbook-stepper, .logbook-stepper-list, .logbook-retest-link-popover, .logbook-retest-form, .cm-editor, .logbook-markdown-editor, textarea, input, select",
			)
		) {
			return false;
		}
		const stage = at.closest(".logbook-pair-stage");
		if (stage) {
			const stageAllows = tabsTakeSwipe({
				dx,
				paneIndex: Number(stage.style.getPropertyValue("--pane-index")) || 0,
				paneCount: stage.querySelectorAll(":scope > section").length,
			});
			if (!stageAllows) return false;
		}
		return panesTakeSwipe({ dx, paneIndex: activeIndex, paneCount: retests.length, inTabs: true });
	}
</script>

{#if $phoneWidth}
	<div class="logbook-retests flex h-full min-h-0 flex-col" data-retests-section>
		{#if retests.length === 0 && !adding}
			<div class="p-4">
				<div class="logbook-text-empty flex items-center gap-3 border border-dashed border-surface-500/40 px-3 py-3">
					<p class="flex-1 text-xs text-dim-50">No retests yet</p>
					<button type="button" class="btn btn-sm gap-1 px-2.5 py-0.5 text-2xs {primary}" data-retest-add on:click={startAdd}>
						<Plus size={12} aria-hidden="true" />Add retest
					</button>
				</div>
			</div>
		{:else}
			<div class="logbook-retest-ribbon flex h-9 flex-none items-stretch border-b border-surface-500/30 bg-surface-100/50 text-xs dark:bg-surface-800/40">
				<div
					bind:this={ribbonEl}
					class="relative flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
					role="tablist"
					aria-label="Retests"
				>
					{#each retests as retest, i (retest.ID)}
						{@const selected = !adding && activeIndex === i}
						<button
							bind:this={ribbonBtns[retest.ID]}
							type="button"
							role="tab"
							aria-selected={selected}
							tabindex={selected ? 0 : -1}
							data-retest-tab={retest.ID}
							data-retest-tab-index={i}
							class="relative flex flex-none items-center gap-1.5 whitespace-nowrap px-3 text-2xs focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500 {selected
								? 'font-bold'
								: 'text-dim-70'}"
							on:click={() => selectMobileRetest(retest.ID)}
							on:keydown={(e) => onRibbonKeydown(e, i)}
						>
							<span class="font-mono tabular-nums">#{i + 1}</span>
							<span class="badge px-1.5 py-0.5 text-3xs font-semibold {RETEST_BADGE[retest.Status] ?? 'variant-soft'}">{retest.Status}</span>
							{#if selected}
								<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>
							{/if}
						</button>
					{/each}
				</div>
				<div class="flex flex-none items-center border-l border-surface-500/25 px-2">
					<button
						type="button"
						class="btn btn-sm h-6 gap-1 px-2 py-0 text-2xs {primary}"
						data-retest-add
						aria-label="Add retest"
						aria-pressed={adding}
						disabled={adding}
						on:click={startAdd}
					>
						<Plus size={12} aria-hidden="true" />New
					</button>
				</div>
			</div>

			{#if adding}
				<div class="min-h-0 flex-1 overflow-auto px-4 py-3 pb-20" data-retest-create>
					<div class="border border-surface-500/30 bg-surface-50/80 p-3 dark:bg-surface-900/50">
						<RetestForm {store} {finding} seq={addSeq} onDone={handleCreated} onCancel={() => (adding = false)} />
					</div>
				</div>
			{:else}
				<!-- Slides by `left`, not transform, so RetestRequests' fixed
				     full-screen sheet inside a retest pane covers the viewport. -->
				<div
					class="logbook-retest-pager relative min-h-0 flex-1 overflow-hidden"
					style="--retest-index: {activeIndex}"
					data-retest-count={retests.length}
					use:swipePanes={{
						index: activeIndex,
						count: retests.length,
						takes: retestTakes,
						onChange: (next) => selectMobileRetest(retests[next]?.ID),
					}}
				>
					<div class="logbook-retest-track absolute inset-y-0 flex" style="width: {retests.length * 100}%">
						{#each retests as retest, i (retest.ID)}
							<div
								class="logbook-retest-pane h-full flex-none overflow-auto px-4 py-3 pb-20"
								style="width: {100 / retests.length}%"
								role="tabpanel"
								data-retest-pane={retest.ID}
								aria-hidden={i !== activeIndex}
								inert={i !== activeIndex || undefined}
							>
								{#if Math.abs(i - activeIndex) <= 1}
									<RetestCard {store} {finding} {retest} index={i + 1} {width} collapsible={false} />
								{/if}
							</div>
						{/each}
					</div>
				</div>
			{/if}
		{/if}
	</div>
{:else}
	<div class="logbook-retests space-y-2" data-retests-section>
		{#if retests.length === 0 && !adding}
			<div class="logbook-text-empty flex items-center gap-3 border border-dashed border-surface-500/40 px-3 py-3">
				<p class="flex-1 text-xs text-dim-50">No retests yet</p>
				<button type="button" class="btn btn-sm gap-1 px-2.5 py-0.5 text-2xs {primary}" data-retest-add on:click={startAdd}>
					<Plus size={12} aria-hidden="true" />Add retest
				</button>
			</div>
		{:else}
			<div class="flex items-center gap-2">
				<span class="flex-1 text-2xs tabular-nums text-dim-60">
					{retests.length} {retests.length === 1 ? "retest" : "retests"}
				</span>
				{#if !adding}
					<button type="button" class="btn btn-sm gap-1 px-2.5 py-0.5 text-2xs {primary}" data-retest-add on:click={startAdd}>
						<Plus size={12} aria-hidden="true" />Retest
					</button>
				{/if}
			</div>

			{#if adding}
				<div class="border border-surface-500/30 bg-surface-50/80 p-3 dark:bg-surface-900/50" data-retest-create>
					<RetestForm {store} {finding} seq={addSeq} onDone={handleCreated} onCancel={() => (adding = false)} />
				</div>
			{/if}

			{#each retests as retest, i (retest.ID)}
				<RetestCard
					{store}
					{finding}
					{retest}
					index={i + 1}
					{width}
					collapsible
					expanded={expandedIds.has(retest.ID)}
					onToggle={() => toggleRetest(retest.ID)}
					onExpand={() => expandRetest(retest.ID)}
				/>
			{/each}
		{/if}
	</div>
{/if}

<style>
	:global(.logbook-retest-pager) {
		touch-action: pan-y;
	}
	:global(.logbook-retest-track) {
		left: calc(var(--retest-index, 0) * -100% + var(--swipe-dx, 0px));
		transition: left 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	:global(.logbook-retest-pager[data-swiping] > .logbook-retest-track) {
		transition: none;
	}
	/* Paint the page's background so Android's WebView leaves no stale pixels
	   under a moving `left` track, and reset --swipe-dx for inner pair stages. */
	:global(.logbook-retest-pane) {
		--swipe-dx: 0px;
		background-color: rgb(var(--color-surface-50));
	}
	:global(html.dark .logbook-retest-pane) {
		background-color: rgb(var(--color-surface-900));
	}
</style>
