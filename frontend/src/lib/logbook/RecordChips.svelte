<script>
	// The record's small items as one row of chips under its header: Ready,
	// or n/m required with the missing items in its tooltip; a finding's
	// CVSS score and vector and its test case (the title opens it, the
	// pencil changes it, + Test case links one); a test case's category. A
	// chip opens its inline fix under the row, flat, with no frame of its own.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { AlertTriangle, BookCheck, Check, Pencil, Plus } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import InlineFix from "./InlineFix.svelte";
	import { cvssOf, fixOn, inChipRow, readinessOf } from "./recordPlaces.js";

	export let store;
	/** "finding" or "testCase". */
	export let kind;
	export let record;
	/** The open inline fix, or null. */
	export let fix = null;
	/** Every test case, to name a finding's. */
	export let testCases = [];
	export let onOpen = (kind, id) => {};
	export let onSave = () => {};
	export let onLeave = () => {};

	$: readiness = readinessOf(kind, record);
	$: mine = fixOn(fix, kind, record);
	$: fixing = mine && inChipRow(mine.item) ? mine.item : null;
	$: cvss = cvssOf(record);
	$: testCase = record.TestCaseID ? testCases.find((t) => String(t.ID) === String(record.TestCaseID)) : null;
	$: category = record.Category?.trim() ?? "";
	// A chip that opens its fix is a button in the theme's variant: neutral,
	// or primary for a missing required item (the CVSS score).
	$: neutral = `btn btn-sm h-7 gap-1.5 px-2 py-0 text-2xs ${neutralVariant($modeCurrent)}`;
	$: primary = `btn btn-sm h-7 gap-1.5 px-2 py-0 text-2xs ${primaryVariant($modeCurrent)}`;
	const label = "flex h-7 items-center gap-1.5 text-2xs";
</script>

<div class="logbook-chips">
	<div class="flex flex-wrap items-center gap-2">
		{#if readiness.ready}
			<span class="logbook-readiness {label} pr-1 font-semibold text-success-700 dark:text-success-400" data-ready
				><Check size={12} />Ready</span
			>
		{:else}
			<span
				class="logbook-readiness {label} pr-1 font-semibold text-warning-800 dark:text-warning-400"
				title="Missing: {readiness.missing.join(', ')}"><AlertTriangle size={12} />{readiness.done}/{readiness.total} required</span
			>
		{/if}
		{#if kind === "finding"}
			{#if cvss}
				<button type="button" class={neutral} title="Edit CVSS score" data-item="CVSSVector" data-fix-open="CVSSVector" on:click={() => store.startFix("CVSSVector")}>
					<span class="opacity-60">CVSS</span><b class="tabular-nums">{cvss.score}</b>
					<code class="hidden max-w-[16rem] truncate bg-transparent p-0 font-mono text-3xs text-inherit opacity-60 sm:inline" title={record.CVSSVector}
						>{cvss.vector}</code
					>
				</button>
			{:else}
				<button type="button" class={primary} data-item="CVSSVector" data-fix-open="CVSSVector" on:click={() => store.startFix("CVSSVector")}
					><Plus size={12} />CVSS score</button
				>
			{/if}
			{#if record.TestCaseID}
				<span class="flex min-w-0 max-w-full items-center gap-px" data-item="TestCaseID">
					<button type="button" class="{neutral} min-w-0" title="Open test case" data-open-test-case on:click={() => onOpen("testCase", record.TestCaseID)}
						><BookCheck size={12} class="flex-none" /><span class="min-w-0 truncate">{testCase?.Title ?? "Test case"}</span></button
					>
					<button
						type="button"
						class="{neutral} flex-none"
						title="Change test case"
						aria-label="Change test case"
						data-fix-open="TestCaseID"
						on:click={() => store.startFix("TestCaseID")}><Pencil size={11} /></button
					>
				</span>
			{:else}
				<button type="button" class={neutral} data-item="TestCaseID" data-fix-open="TestCaseID" on:click={() => store.startFix("TestCaseID")}
					><Plus size={12} />Test case</button
				>
			{/if}
		{:else if category}
			<button type="button" class={neutral} title="Change category" data-item="Category" data-fix-open="Category" on:click={() => store.startFix("Category")}
				><span class="opacity-60">Category</span>{category}</button
			>
		{:else}
			<button type="button" class={neutral} data-item="Category" data-fix-open="Category" on:click={() => store.startFix("Category")}
				><Plus size={12} />Category</button
			>
		{/if}
	</div>
	{#if fixing}
		<div class="logbook-chip-fix -mx-3 mt-2">
			<InlineFix {store} {fix} {testCases} on:save={onSave} on:leave={onLeave} />
		</div>
	{/if}
</div>
