<script>
	// The record's small items as one row of chips under its header: Ready,
	// or n/m required with the missing items in its tooltip; a finding's
	// CVSS score and vector and its test case (the title opens it, the
	// pencil changes it, + Test case links one); a test case's category. A
	// chip opens its inline fix under the row, flat, with no frame of its own.
	import { AlertTriangle, BookCheck, Check, Pencil, Plus } from "lucide-svelte";
	import InlineFix from "./InlineFix.svelte";
	import { inChipRow, readinessOf } from "./recordPlaces.js";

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
	$: fixing = fix && fix.kind === kind && String(fix.id) === String(record.ID) && inChipRow(fix.item) ? fix.item : null;
	$: testCase = record.TestCaseID ? testCases.find((t) => String(t.ID) === String(record.TestCaseID)) : null;
	$: category = record.Category?.trim() ?? "";
	const chip = "flex h-7 items-center gap-1.5 px-2 text-2xs ring-1 ring-surface-500/30";
	const button = `${chip} hover:bg-surface-500/10`;
</script>

<div class="logbook-chips">
	<div class="flex flex-wrap items-center gap-2">
		{#if readiness.ready}
			<span class="logbook-readiness {chip} font-semibold text-success-700 dark:text-success-400" data-ready
				><Check size={12} />Ready</span
			>
		{:else}
			<span
				class="logbook-readiness {chip} font-semibold text-warning-800 dark:text-warning-400"
				title="Missing: {readiness.missing.join(', ')}"><AlertTriangle size={12} />{readiness.done}/{readiness.total} required</span
			>
		{/if}
		{#if kind === "finding"}
			{#if record.CVSSVector?.trim()}
				<button type="button" class={button} title="Edit CVSS score" data-item="CVSSVector" data-fix-open="CVSSVector" on:click={() => store.startFix("CVSSVector")}>
					<span class="opacity-60">CVSS</span><b class="tabular-nums">{Number(record.CVSSScore).toFixed(1)}</b>
					<code class="hidden max-w-[16rem] truncate bg-transparent p-0 font-mono text-3xs opacity-60 sm:inline" title={record.CVSSVector}
						>{record.CVSSVector.replace("CVSS:3.1/", "")}</code
					>
				</button>
			{:else}
				<button
					type="button"
					class="{button} font-semibold text-warning-800 dark:text-warning-400"
					data-item="CVSSVector"
					data-fix-open="CVSSVector"
					on:click={() => store.startFix("CVSSVector")}><Plus size={12} />CVSS score</button
				>
			{/if}
			{#if record.TestCaseID}
				<span class="{chip} min-w-0 max-w-full" data-item="TestCaseID">
					<BookCheck size={12} class="flex-none text-tertiary-500" />
					<button type="button" class="min-w-0 truncate hover:underline" title="Open test case" data-open-test-case on:click={() => onOpen("testCase", record.TestCaseID)}
						>{testCase?.Title ?? "Test case"}</button
					>
					<button
						type="button"
						class="flex-none opacity-50 hover:opacity-100"
						title="Change test case"
						aria-label="Change test case"
						data-fix-open="TestCaseID"
						on:click={() => store.startFix("TestCaseID")}><Pencil size={11} /></button
					>
				</span>
			{:else}
				<button
					type="button"
					class="{button} opacity-60 hover:opacity-100"
					data-item="TestCaseID"
					data-fix-open="TestCaseID"
					on:click={() => store.startFix("TestCaseID")}><Plus size={12} />Test case</button
				>
			{/if}
		{:else if category}
			<button type="button" class={button} title="Change category" data-item="Category" data-fix-open="Category" on:click={() => store.startFix("Category")}
				><span class="opacity-60">Category</span>{category}</button
			>
		{:else}
			<button
				type="button"
				class="{button} opacity-60 hover:opacity-100"
				data-item="Category"
				data-fix-open="Category"
				on:click={() => store.startFix("Category")}><Plus size={12} />Category</button
			>
		{/if}
	</div>
	{#if fixing}
		<div class="logbook-chip-fix -mx-3 mt-2">
			<InlineFix {store} {fix} {testCases} on:save={onSave} on:leave={onLeave} />
		</div>
	{/if}
</div>
