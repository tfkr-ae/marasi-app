<script>
	// A finding or test case in the workspace: Back, its severity (or the
	// test-case icon) and title, then Next, Edit and Delete; below, the chip
	// row (readiness, CVSS, test case or category: RecordChips), the text
	// tabs (RecordTexts: a click on the text edits it; a test case's
	// Findings tab folds its findings open) and the evidence (whose tab row
	// holds the linked requests: EvidenceSection). An item filled in place
	// saves on its own; moving away from one with input asks first.
	import { phoneWidth } from "../platform.js";
	import { tick } from "svelte";
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { ArrowLeft, ArrowRight, BookCheck, Pencil, Trash2 } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { toastError } from "../toasts.js";
	import EvidenceSection from "./EvidenceSection.svelte";
	import RecordChips from "./RecordChips.svelte";
	import RecordTexts from "./RecordTexts.svelte";
	import { SEVERITY_BADGE } from "./severityColors.js";
	import { ITEMS, linkedOf } from "../../stores/logbookStore";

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

	let width = 0;
	// The record's scrolling body: on a phone the evidence box is as tall as
	// it, so scrolled down to it, the stepper and pair fill the screen.
	let bodyHeight = 0;
	let body;
	let keepButton;
	const toastStore = getToastStore();

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: fix = $store.fix;
	$: leaving = !!fix?.leaving;
	$: if (leaving) tick().then(() => keepButton?.focus());

	async function saveFix() {
		const result = await store.saveFix();
		if (result.ok) {
			if (result.done) toastStore.trigger({ message: `${result.kind === "finding" ? "Finding" : "Test case"} done`, background: "variant-filled-success" });
		} else if (result.error) toastError(toastStore, "Not saved", result.error);
	}
	$: links = linkedOf($store, kind, record);
	// A record opens at the item it opened on (`focus`, else the first
	// missing one its fix arrived at): its tab, chip or the evidence's Link,
	// with the fix open and scrolled into view; else at the top.
	let shown = null;
	$: if (body && `${kind}:${record.ID}:${focus}` !== shown) {
		shown = `${kind}:${record.ID}:${focus}`;
		const at = focus ?? (fix && fix.kind === kind && String(fix.id) === String(record.ID) ? fix.item : null);
		body.scrollTo?.({ top: 0 });
		if (at)
			tick().then(() => {
				const place = body?.querySelector(`.logbook-fix[data-fix="${at}"]`) ?? body?.querySelector(`[data-item="${at}"]`);
				place?.scrollIntoView?.({ block: "nearest" });
			});
	}
	const heading = "mb-1.5 text-3xs font-bold uppercase tracking-wider opacity-50";

	// The page's keys for the linked requests (EvidenceSection).
	let evidence;
	/** Picks the linked request `delta` steps away. */
	export const stepRequest = (delta) => evidence?.stepRequest(delta);
	/** Toggles the picked request's note. */
	export const toggleNote = () => evidence?.toggleNote();
</script>

<div class="logbook-record relative flex h-full min-h-0 flex-col" bind:clientWidth={width} data-kind={kind} data-id={record.ID}>
	<header class="logbook-record-head flex h-12 flex-none items-center gap-2 border-b border-surface-500/30 px-4">
		<button id="logbookBack" class="btn btn-sm flex-none {primary}" title={$store.trail.length ? "Back (Esc)" : "Back to the list (Esc)"} on:click={onBack}
			><ArrowLeft size={12} class="mr-1" />Back</button
		>
		{#if kind === "finding"}
			<span class="record-badge badge flex-none px-2.5 py-1.5 text-xs leading-5 font-bold {SEVERITY_BADGE[record.Severity] ?? 'variant-soft'}"
				>{record.Severity || "None"}</span
			>
		{:else}
			<BookCheck size={15} class="record-badge flex-none text-tertiary-500" />
		{/if}
		<h1 class="min-w-0 flex-1 truncate text-sm font-bold" title={record.Title}>{record.Title}</h1>
		<button id="logbookNext" class="btn btn-sm flex-none {primary}" disabled={!hasNext} title={nextTitle} on:click={onNext}
			aria-label="Next"><span class="btn-content"><span class="record-label">Next</span><ArrowRight size={12} class="ml-1" /></span></button
		>
		<button id="logbookEdit" class="btn btn-sm flex-none {primary}" title="Edit" on:click={onEdit}
			aria-label="Edit"><span class="btn-content"><Pencil size={12} class="mr-1" /><span class="record-label">Edit</span></span></button
		>
		<button id="logbookDelete" class="btn btn-sm flex-none px-2.5 {primary}" title="Delete" aria-label="Delete" on:click={onDelete}
			><span class="flex h-5 items-center"><Trash2 size={14} /></span></button
		>
	</header>
	<!-- A modal makes the page inert, and Chrome then drops this pane's
	     scrollbar; the stable gutter keeps the record's buttons where they
	     were when the modal closes and the scrollbar comes back. -->
	<div bind:this={body} bind:clientHeight={bodyHeight} class="flex min-h-0 flex-1 flex-col overflow-auto px-4 py-3 [scrollbar-gutter:stable]">
		<RecordChips {store} {kind} {record} {fix} testCases={$store.testCases} {onOpen} onSave={saveFix} onLeave={onBack} />
		{#key `${kind}:${record.ID}`}
			<div class="mt-4">
				<RecordTexts {store} {kind} {record} {fix} testCases={$store.testCases} {links} wide={width > 900} {onOpen} onSave={saveFix} onLeave={onBack} />
			</div>
		{/key}
		<h2 class="{heading} mt-5">Evidence</h2>
		<EvidenceSection
			bind:this={evidence}
			{store}
			{kind}
			{record}
			{fix}
			testCases={$store.testCases}
			{width}
			boxStyle={$phoneWidth ? `flex: none; height: ${Math.max(440, bodyHeight - 24)}px` : ""}
			onSave={saveFix}
			onLeave={onBack}
		/>
	</div>
	{#if leaving}
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<div class="absolute inset-0 z-40 flex items-center justify-center bg-black/30" on:mousedown|self={() => store.keepFix()}>
			<div class="card w-[22.5rem] space-y-3 p-4 text-xs shadow-2xl bg-surface-50-800-token" role="alertdialog" aria-label="Unsaved changes" data-leave-prompt>
				<h3 class="text-base font-bold">Unsaved changes</h3>
				<p>Your changes to the {(ITEM_LABEL[fix.item] ?? "item").toLowerCase()} aren't saved.</p>
				<div class="flex justify-end gap-2 pt-1">
					<button bind:this={keepButton} type="button" class="btn btn-sm {neutral}" on:click={() => store.keepFix()}>Keep editing</button>
					<button type="button" class="btn btn-sm {primary}" on:click={() => store.discardFix()}>Discard</button>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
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
		:global(html.mobile .logbook-record-head > .record-badge) {
			order: -2;
		}
		:global(html.mobile .logbook-record-head > h1) {
			order: -1;
			flex: 1 0 calc(100% - 5rem);
			white-space: normal;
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
	}
	/* The Logbook record's actions, narrow mobile: Next, Edit and Delete are
	   icon tiles of one size, as tall as Back. */
	@media (max-width: 40rem) {
		:global(html.mobile .logbook-record-head > .btn) {
			height: 2.25rem;
		}
		:global(html.mobile .logbook-record-head > #logbookNext),
		:global(html.mobile .logbook-record-head > #logbookEdit),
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
