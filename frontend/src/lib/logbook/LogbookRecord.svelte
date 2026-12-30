<script>
	// A finding or test case in the workspace: Back, its severity (or the
	// test-case icon) and title, then Next, Edit and Delete; below, the chip
	// row (readiness, CVSS, test case or category: RecordChips), the text
	// tabs (RecordTexts: a click on the text edits it; a test case's
	// Findings tab folds its findings open) and the evidence (whose tab row
	// holds the linked requests: EvidenceSection). An item filled in place
	// saves on its own; moving away from one with input asks first.
	import { phoneWidth } from "../platform.js";
	import { observeSize } from "../observeSize.js";
	import { tick } from "svelte";
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { AlertTriangle, ArrowLeft, ArrowRight, BookCheck, Hammer, Pencil, Trash2 } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { toastError, toastDone } from "../toasts.js";
	import EvidenceSection from "./EvidenceSection.svelte";
	import RecordChips from "./RecordChips.svelte";
	import RecordDetails from "./RecordDetails.svelte";
	import RecordText from "./RecordText.svelte";
	import RecordTexts from "./RecordTexts.svelte";
	import RetestsSection from "./RetestsSection.svelte";
	import { fixOn, phoneTabOf, phoneTabsOf, textTabsOf } from "./recordPlaces.js";
	import { swipePanes, tabsTakeSwipe } from "../paneSwipe.js";
	import { RETEST_BADGE } from "./retestColors.js";
	import { SEVERITY_BADGE } from "./severityColors.js";
	import { ITEMS, latestRetestOf, linkedOf } from "../../stores/logbookStore";

	const ITEM_LABEL = Object.fromEntries([...ITEMS.finding, ...ITEMS.testCase].map((i) => [i.key, i.label]));

	export let store;
	/** "finding" or "testCase". */
	export let kind;
	export let record;
	/** The key of the item it opened at, such as a gap from the export, or null. */
	export let focus = null;
	/** Whether Next has a record to go to. */
	export let hasNext = false;
	export let nextTitle = "Next (N)";
	export let onBack = () => {};
	export let onNext = () => {};
	export let onEdit = () => {};
	export let onDelete = () => {};
	export let onOpen = (kind, id) => {};
	/** Opens the extension actions on the record, or null while none is on offer. */
	export let onExtensions = null;

	let width = 0;
	// The record's scrolling body on the desktop; on a phone each tab's
	// pane scrolls on its own (`panes`, by PHONE_TABS key).
	let body;
	let panes = {};
	let keepButton;
	const toastStore = getToastStore();

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: fix = $store.fix;
	$: requestsFix = $store.requestsFix;
	$: leavingFix = fix?.leaving ? fix : requestsFix?.leaving ? requestsFix : null;
	$: leavingBoth = Boolean(fix?.leaving && requestsFix?.leaving);
	$: leaving = !!leavingFix;
	$: if (leaving) tick().then(() => keepButton?.focus());

	function handleSaveResult(result) {
		if (result.ok) {
			if (result.done) toastDone(toastStore, `${result.kind === "finding" ? "Finding" : "Test case"} done`);
		} else if (result.error) toastError(toastStore, "Not saved", result.error);
	}
	async function saveFix() {
		handleSaveResult(await store.saveFix());
	}
	async function saveRequestsFix() {
		handleSaveResult(await store.saveRequestsFix());
	}
	$: links = linkedOf($store, kind, record);
	$: latestRetest = kind === "finding" ? latestRetestOf(record) : null;
	// A record opens at the item it opened on (`focus`, else the first
	// missing one its fix arrived at): its tab, chip or the evidence's Link,
	// with the fix open and scrolled into view; else at the top. On a phone
	// that is inside the pane of the tab holding it, scrolled by hand:
	// scrollIntoView would also scroll the tabs' pager sideways.
	let shown = null;
	$: if (($phoneWidth ? panes.text : body) && `${kind}:${record.ID}:${focus}` !== shown) {
		shown = `${kind}:${record.ID}:${focus}`;
		const at = focus ?? fixOn(fix, kind, record)?.item ?? fixOn(requestsFix, kind, record)?.item ?? null;
		// After the tab has followed the fix (follow, below).
		tick().then(() => {
			for (const container of $phoneWidth ? Object.values(panes) : [body]) container?.scrollTo?.({ top: 0 });
			if (at) reveal($phoneWidth ? panes[tab] : body, at);
		});
	}
	function reveal(container, at) {
		const place = container?.querySelector(`.logbook-fix[data-fix="${at}"]`) ?? container?.querySelector(`[data-item="${at}"]`);
		if (!place) return;
		if (container === body) return place.scrollIntoView?.({ block: "nearest" });
		const top = place.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
		container.scrollTo?.({ top: Math.max(0, top - 12) });
	}
	const heading = "mb-1.5 text-3xs font-bold uppercase tracking-wider opacity-50";

	// On a phone: Writeup | Evidence | Retests | Details for findings (and
	// Note | Evidence | Details for test cases), paged by a horizontal swipe
	// (paneSwipe.js) that the swipes inside keep where they apply (tabsTakeSwipe).
	let tab = "text";
	$: phoneTabs = phoneTabsOf(kind, record);
	$: phoneTabKeys = phoneTabs.map((t) => t.key);
	$: if (!phoneTabKeys.includes(tab)) tab = phoneTabKeys[0];
	$: tabIndex = Math.max(0, phoneTabKeys.indexOf(tab));
	$: paneWidthClass = phoneTabs.length === 4 ? "w-1/4" : "w-1/3";
	$: texts = textTabsOf(kind, record).filter((t) => t.key !== "Findings" && t.key !== "Retests");
	$: mine = fixOn(fix, kind, record);
	$: reqMine = fixOn(requestsFix, kind, record);
	// Each record opens on its first tab, or the one holding the item it
	// opened at; a fix shows the tab that holds it.
	let tabFor = null;
	$: if (`${kind}:${record.ID}:${focus}` !== tabFor) {
		tabFor = `${kind}:${record.ID}:${focus}`;
		tab = phoneTabOf(focus) ?? "text";
	}
	// Only on a new fix (its `seq`), tracked per slot so closing the Link
	// requests popover never bounces the phone back to an already-open fix's tab.
	let followedFix = null;
	let followedReq = null;
	$: followFix(mine);
	$: followReq(reqMine);
	function followFix(next) {
		const key = next ? `${tabFor}:${next.item}:${next.seq}` : null;
		if (key === followedFix) return;
		followedFix = key;
		const to = phoneTabOf(next?.item);
		if (to != null) tab = to;
	}
	function followReq(next) {
		const key = next ? `${tabFor}:Requests:${next.seq}` : null;
		if (key === followedReq) return;
		followedReq = key;
		if (next) tab = "evidence";
	}
	function takes(dx, target) {
		const at = target?.closest ? target : target?.parentElement;
		if (!at) return true;
		if (
			at.closest(
				".logbook-evidence-expanded, .logbook-artifact-inspect, .logbook-stepper, .logbook-stepper-list, .logbook-evidence-fix, .logbook-retest-ribbon, .logbook-retest-link-popover, .logbook-retest-form, .cm-editor, .logbook-markdown-editor, textarea, input, select",
			)
		)
			return false;
		const stage = at.closest(".logbook-pair-stage");
		if (
			stage &&
			!tabsTakeSwipe({
				dx,
				paneIndex: Number(stage.style.getPropertyValue("--pane-index")) || 0,
				paneCount: stage.querySelectorAll(":scope > section").length,
			})
		)
			return false;
		const retestPager = at.closest(".logbook-retest-pager");
		if (
			retestPager &&
			!tabsTakeSwipe({
				dx,
				paneIndex: Number(retestPager.style.getPropertyValue("--retest-index")) || 0,
				paneCount: Number(retestPager.dataset.retestCount) || 1,
			})
		)
			return false;
		return true;
	}

	// The page's keys for the linked requests (EvidenceSection); on a phone
	// they show the Evidence tab first.
	let evidence;
	/** Picks the linked request `delta` steps away. */
	export const stepRequest = (delta) => {
		tab = "evidence";
		evidence?.stepRequest(delta);
	};
	/** Toggles the picked request's note. */
	export const toggleNote = () => {
		tab = "evidence";
		evidence?.toggleNote();
	};
	/** Toggles the picked request's response render mode. */
	export const toggleRender = () => {
		tab = "evidence";
		evidence?.toggleRender();
	};
	/** Expands or collapses the evidence section. */
	export const toggleEvidenceFullscreen = () => {
		tab = "evidence";
		evidence?.toggleFullscreen();
	};
	/** Starts the linked-requests inline fix. */
	export const linkRequests = () => {
		tab = "evidence";
		evidence?.linkRequests();
	};
</script>

<div
	class="logbook-record relative flex h-full min-h-0 flex-col"
	use:observeSize={{ onWidth: (w) => (width = w) }}
	data-kind={kind}
	data-id={record.ID}
>
	<header class="logbook-record-head flex h-12 flex-none items-center gap-2 border-b border-surface-500/30 px-4">
		<button id="logbookBack" class="btn btn-sm flex-none {primary}" title={$store.trail.length ? "Back (Esc)" : "Back to the list (Esc)"} on:click={onBack}
			><ArrowLeft size={12} class="mr-1" />Back</button
		>
		<div class="record-title flex min-w-0 flex-1 items-center gap-2">
			{#if kind === "finding"}
				<span class="record-badge badge flex-none px-2.5 py-1.5 text-xs leading-5 font-bold {SEVERITY_BADGE[record.Severity] ?? 'variant-soft'}"
					>{record.Severity || "None"}</span
				>
				{#if latestRetest}
					<span
						class="record-retest-badge logbook-retest-badge badge flex-none px-2 py-1.5 text-xs leading-5 font-semibold {RETEST_BADGE[latestRetest.Status] ?? 'variant-soft'}"
						data-retest-badge={latestRetest.Status}
						title="Latest retest: {latestRetest.Status}"
						>{latestRetest.Status}</span
					>
				{/if}
			{:else}
				<BookCheck size={15} class="record-badge flex-none text-tertiary-500" />
			{/if}
			<h1 class="min-w-0 flex-1 truncate text-sm font-bold" title={record.Title}>{record.Title}</h1>
		</div>
		<button id="logbookNext" class="btn btn-sm flex-none {primary}" disabled={!hasNext} title={nextTitle} on:click={onNext}
			aria-label="Next"><span class="btn-content"><span class="record-label">Next</span><ArrowRight size={12} class="ml-1" /></span></button
		>
		<button id="logbookEdit" class="btn btn-sm flex-none {primary}" title="Edit" on:click={onEdit}
			aria-label="Edit"><span class="btn-content"><Pencil size={12} class="mr-1" /><span class="record-label">Edit</span></span></button
		>
		{#if onExtensions}
			<button id="logbookExtensions" class="btn btn-sm flex-none px-2.5 {primary}" title="Rigs" aria-label="Rigs" aria-haspopup="menu" on:click={onExtensions}
				><span class="flex h-5 items-center"><Hammer size={14} aria-hidden="true" /></span></button
			>
		{/if}
		<button id="logbookDelete" class="btn btn-sm flex-none px-2.5 {primary}" title="Delete" aria-label="Delete" on:click={onDelete}
			><span class="flex h-5 items-center"><Trash2 size={14} /></span></button
		>
	</header>
	{#if $phoneWidth}
		<div class="logbook-phone-tabs flex h-10 flex-none items-stretch border-b border-surface-500/30 text-xs" role="tablist">
			{#each phoneTabs as t (t.key)}
				<button
					type="button"
					role="tab"
					aria-selected={tab === t.key}
					data-phone-tab={t.key}
					class="relative flex flex-1 items-center justify-center gap-1 {tab === t.key ? 'font-bold' : 'opacity-70'}"
					on:click={() => (tab = t.key)}
				>
					{t.label}
					{#if t.count != null}<span class="text-3xs font-normal opacity-60">{t.count}</span>{/if}
					{#if t.dot}<span class="logbook-details-dot h-1.5 w-1.5 rounded-full bg-warning-500" title="Required items missing"></span>{/if}
					{#if tab === t.key}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
				</button>
			{/each}
		</div>
		<!-- The tabs slide by `left`, not a transform, so the evidence's full
		     screen (position: fixed) inside them still covers the screen. -->
		<div
			class="logbook-phone-pager relative min-h-0 flex-1 overflow-hidden"
			style="--tab-index: {tabIndex}"
			use:swipePanes={{ index: tabIndex, count: phoneTabs.length, takes, onChange: (next) => (tab = phoneTabKeys[next]) }}
		>
			<div class="logbook-phone-track absolute inset-y-0 flex" style="width: {phoneTabs.length * 100}%">
				<div bind:this={panes.text} class="logbook-phone-pane h-full {paneWidthClass} flex-none overflow-auto px-4 py-3" data-phone-pane="text" aria-hidden={tab !== "text"}>
					{#key `${kind}:${record.ID}`}
						<div class="space-y-5 pb-20">
							{#each texts as t (t.key)}
								<section data-item={t.key}>
									<h2 class="{heading} flex items-center gap-1.5">
										{t.label}
										{#if t.missing}<AlertTriangle size={11} class="text-warning-700 opacity-100 dark:text-warning-400" />{/if}
									</h2>
									<RecordText
										{store}
										testCases={$store.testCases}
										onSave={saveFix}
										onLeave={onBack}
										fix={mine?.item === t.key ? mine : null}
										itemKey={t.key}
										label={t.label}
										text={record[t.key] ?? ""}
										markdown={t.markdown}
										artifacts={record.Artifacts ?? []}
										editable={t.editable}
										required={t.missing}
										maxRem={0}
									/>
								</section>
							{/each}
						</div>
					{/key}
				</div>
				<div bind:this={panes.evidence} class="logbook-phone-pane flex h-full {paneWidthClass} flex-none flex-col" data-phone-pane="evidence" aria-hidden={tab !== "evidence"}>
					<EvidenceSection
						bind:this={evidence}
						{store}
						{kind}
						{record}
						{fix}
						{requestsFix}
						{width}
						boxStyle="min-height: 0; --tw-ring-shadow: 0 0 #0000"
						onSaveRequests={saveRequestsFix}
					/>
				</div>
				{#if kind === "finding"}
					<div
						bind:this={panes.retests}
						class="logbook-phone-pane flex h-full {paneWidthClass} flex-none flex-col"
						role="tabpanel"
						data-phone-pane="retests"
						aria-hidden={tab !== "retests"}
						inert={tab !== "retests" || undefined}
					>
						{#key `${kind}:${record.ID}`}
							<RetestsSection {store} finding={record} {width} />
						{/key}
					</div>
				{/if}
				<div bind:this={panes.details} class="logbook-phone-pane h-full {paneWidthClass} flex-none overflow-auto px-4 py-3" data-phone-pane="details" aria-hidden={tab !== "details"}>
					{#key `${kind}:${record.ID}`}
						<RecordDetails
							{store}
							{kind}
							{record}
							{fix}
							{links}
							testCases={$store.testCases}
							{onOpen}
							onRequests={() => (tab = "evidence")}
							onSave={saveFix}
							onLeave={onBack}
						/>
					{/key}
				</div>
			</div>
		</div>
	{:else}
	<!-- A modal makes the page inert, and Chrome then drops this pane's
	     scrollbar; the stable gutter keeps the record's buttons where they
	     were when the modal closes and the scrollbar comes back. -->
	<div bind:this={body} class="flex min-h-0 flex-1 flex-col overflow-auto px-4 py-3 [scrollbar-gutter:stable]">
		<RecordChips {store} {kind} {record} {fix} testCases={$store.testCases} {onOpen} onSave={saveFix} onLeave={onBack} />
		{#key `${kind}:${record.ID}`}
			<div class="mt-4">
				<RecordTexts {store} {kind} {record} {fix} testCases={$store.testCases} {links} wide={width > 900} {width} {onOpen} onSave={saveFix} onLeave={onBack} />
			</div>
		{/key}
		<h2 class="{heading} mt-5">Evidence</h2>
		<EvidenceSection
			bind:this={evidence}
			{store}
			{kind}
			{record}
			{fix}
			{requestsFix}
			{width}
			onSaveRequests={saveRequestsFix}
		/>
	</div>
	{/if}
	{#if leaving}
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<div class="absolute inset-0 z-40 flex items-center justify-center bg-black/30" on:mousedown|self={() => store.keepFix()}>
			<div class="card w-[22.5rem] space-y-3 p-4 text-xs shadow-2xl" role="alertdialog" aria-label="Unsaved changes" data-leave-prompt>
				<h3 class="text-base font-bold">Unsaved changes</h3>
				<p>
					{#if leavingBoth}
						Your changes aren't saved.
					{:else}
						Your changes to the {(ITEM_LABEL[leavingFix.item] ?? "item").toLowerCase()} aren't saved.
					{/if}
				</p>
				<div class="flex justify-end gap-2 pt-1">
					<button bind:this={keepButton} type="button" class="btn btn-sm {neutral}" on:click={() => store.keepFix()}>Keep editing</button>
					<button type="button" class="btn btn-sm {primary}" disabled={Boolean(leavingFix.saving || (leavingBoth && (fix?.saving || requestsFix?.saving)))} on:click={() => store.discardFix()}>Discard</button>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	/* The phone's tabs: the track sits one tab-width left per tab and
	   follows the finger by paneSwipe.js's --swipe-dx, with no transition
	   while it drags. Each tab resets --swipe-dx, so the pagers inside (the
	   stepper, the request's panes) don't inherit the tabs' drag. */
	:global(.logbook-phone-pager) {
		touch-action: pan-y;
	}
	:global(.logbook-phone-track) {
		left: calc(var(--tab-index, 0) * -100% + var(--swipe-dx, 0px));
		transition: left 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	:global(.logbook-phone-pager[data-swiping] > .logbook-phone-track) {
		transition: none;
	}
	/* Each tab paints the page's background: Android's web view leaves stale
	   pixels under a transparent pane on a track that moves by `left` (the
	   neighbouring tab's edge, an old tab row). */
	:global(.logbook-phone-pane) {
		--swipe-dx: 0px;
		background-color: rgb(var(--color-surface-50));
	}
	:global(html.dark .logbook-phone-pane) {
		background-color: rgb(var(--color-surface-900));
	}
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	@media (max-width: 40rem) {
		:global(html.mobile .logbook-record-head) {
			flex-wrap: wrap;
			height: auto;
			padding-top: 0.5rem;
			padding-bottom: 0.5rem;
			row-gap: 0.5rem;
		}
		:global(html.mobile .logbook-record-head > .record-title) {
			order: -1;
			flex: 1 0 100%;
			flex-wrap: wrap;
		}
		:global(html.mobile .logbook-record-head > .record-title > h1) {
			white-space: normal;
			flex: 1 1 10rem;
		}
		:global(html.mobile .logbook-record-head > #logbookNext) {
			margin-left: auto;
		}
		:global(html.mobile .logbook-record-head .record-label) {
			display: none;
		}
		:global(html.mobile .logbook-record-head svg.ml-1),
		:global(html.mobile .logbook-record-head svg.mr-1) {
			margin: 0;
		}
		/* The Logbook record's actions, narrow mobile: Next, Edit and Delete are
		   icon tiles of one size, as tall as Back. */
		:global(html.mobile .logbook-record-head > .btn) {
			height: 2.25rem;
		}
		:global(html.mobile .logbook-record-head > #logbookNext),
		:global(html.mobile .logbook-record-head > #logbookEdit),
		:global(html.mobile .logbook-record-head > #logbookExtensions),
		:global(html.mobile .logbook-record-head > #logbookDelete) {
			width: 2.75rem;
			padding: 0;
			justify-content: center;
		}
		:global(html.mobile .logbook-record-head > .btn svg) {
			width: 16px;
			height: 16px;
		}
	}
</style>
