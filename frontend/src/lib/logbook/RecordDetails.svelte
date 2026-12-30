<script>
	// The phone's Details tab: a short property list (the required count, a
	// finding's CVSS score or a test case's category, and the linked
	// requests, which go to the Evidence tab), the chip items' inline fix
	// under it, then the finding's test case (Change or Link in its
	// header) or the test case's findings, each folding open in place
	// (LinkedRecords, stacked).
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { AlertTriangle, Check, ChevronRight, Pencil, Plus } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import InlineFix from "./InlineFix.svelte";
	import LinkedRecords from "./LinkedRecords.svelte";
	import { cvssOf, fixOn, inChipRow, readinessOf } from "./recordPlaces.js";

	export let store;
	/** "finding" or "testCase". */
	export let kind;
	export let record;
	/** The open inline fix, or null. */
	export let fix = null;
	export let testCases = [];
	/** From linkedOf: the finding's test case, or the test case's findings. */
	export let links = [];
	export let onOpen = (kind, id) => {};
	/** Shows the Evidence tab. */
	export let onRequests = () => {};
	export let onSave = () => {};
	export let onLeave = () => {};

	$: readiness = readinessOf(kind, record);
	$: mine = fixOn(fix, kind, record);
	$: fixing = mine && inChipRow(mine.item) ? mine.item : null;
	$: cvss = cvssOf(record);
	$: primary = primaryVariant($modeCurrent);
	$: nRequests = (record.Requests ?? []).length;
	$: category = record.Category?.trim() ?? "";
	const heading = "text-3xs font-bold uppercase tracking-wider opacity-50";
	const row = "grid w-full grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-2 px-3 min-h-11 py-1.5 text-left text-xs";
	const warn = "font-semibold text-warning-800 dark:text-warning-400";
</script>

<div class="logbook-details space-y-5 pb-20">
	<section>
		<h2 class="mb-1.5 flex items-center gap-2 {heading}">
			<span>Required</span>
			{#if readiness.ready}
				<span class="logbook-readiness flex items-center gap-1 normal-case tracking-normal text-success-700 opacity-100 dark:text-success-400" data-ready
					><Check size={11} />Ready</span
				>
			{:else}
				<span class="logbook-readiness normal-case tracking-normal opacity-100 {warn}" title="Missing: {readiness.missing.join(', ')}"
					>{readiness.done}/{readiness.total}</span
				>
			{/if}
		</h2>
		<div class="divide-y divide-surface-500/20 ring-1 ring-surface-500/25">
			{#if kind === "finding"}
				<button type="button" class={row} data-item="CVSSVector" data-fix-open="CVSSVector" on:click={() => store.startFix("CVSSVector")}>
					<span class="font-semibold">CVSS score</span>
					{#if cvss}
						<span class="flex min-w-0 items-center gap-2"
							><b class="tabular-nums">{cvss.score}</b><code class="truncate bg-transparent p-0 font-mono text-3xs opacity-60"
								>{cvss.vector}</code
							></span
						>
					{:else}
						<span class="flex items-center gap-1 {warn}"><AlertTriangle size={11} />Missing</span>
					{/if}
					<span class="p-1 opacity-50">{#if cvss}<Pencil size={12} />{:else}<Plus size={12} />{/if}</span>
				</button>
			{:else}
				<button type="button" class={row} data-item="Category" data-fix-open="Category" on:click={() => store.startFix("Category")}>
					<span class="font-semibold">Category</span>
					<span class={category ? "" : "opacity-50"}>{category || "Not set"}</span>
					<span class="p-1 opacity-50">{#if category}<Pencil size={12} />{:else}<Plus size={12} />{/if}</span>
				</button>
			{/if}
			<button type="button" class={row} data-details-requests on:click={onRequests}>
				<span class="font-semibold">Requests</span>
				<span class={nRequests ? "" : kind === "finding" ? warn : "opacity-50"}
					>{nRequests ? `${nRequests} linked` : kind === "finding" ? "Missing" : "None"}</span
				>
				<span class="p-1 opacity-50"><ChevronRight size={12} /></span>
			</button>
		</div>
		{#if fixing}
			<div class="logbook-chip-fix -mx-3 mt-2"><InlineFix {store} {fix} {testCases} on:save={onSave} on:leave={onLeave} /></div>
		{/if}
	</section>
	<section>
		{#if kind === "finding"}
			<div class="mb-1.5 flex items-center gap-2">
				<h2 class="flex-1 {heading}">Test case</h2>
				<button
					type="button"
					class="btn btn-sm px-2 py-0.5 text-2xs {primary}"
					title={record.TestCaseID ? "Change test case" : "Link test case"}
					aria-label={record.TestCaseID ? "Change test case" : "Link test case"}
					data-item="TestCaseID"
					data-fix-open="TestCaseID"
					on:click={() => store.startFix("TestCaseID")}
					>{#if record.TestCaseID}<Pencil size={11} />{:else}<Plus size={11} />Link{/if}</button
				>
			</div>
		{:else}
			<h2 class="mb-1.5 {heading}">Findings <span class="font-normal">{links.length}</span></h2>
		{/if}
		<LinkedRecords {store} {kind} {links} {onOpen} stacked />
	</section>
</div>
