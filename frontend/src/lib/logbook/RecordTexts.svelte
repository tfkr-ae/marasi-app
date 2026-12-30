<script>
	// The record's text in tabs between the chip row and the evidence:
	// Writeup | Treatment plan for a finding, Note | Description | Findings
	// for a test case (textTabsOf). A tab whose required item is missing is
	// marked. Every panel sits in one grid cell, the others hidden, so the
	// cell is as tall as the tallest panel and switching tabs never moves
	// the evidence below. An inline fix on a text brings its tab forward and
	// opens in place of the text (RecordText).
	import { AlertTriangle } from "lucide-svelte";
	import LinkedRecords from "./LinkedRecords.svelte";
	import RecordText from "./RecordText.svelte";
	import RetestsSection from "./RetestsSection.svelte";
	import { fixOn, textTabOf, textTabsOf } from "./recordPlaces.js";

	export let store;
	/** "finding" or "testCase". */
	export let kind;
	export let record;
	/** The open inline fix, or null. */
	export let fix = null;
	export let testCases = [];
	/** A test case's findings, from linkedOf. */
	export let links = [];
	export let wide = false;
	export let width = 1200;
	export let onOpen = (kind, id) => {};
	export let onSave = () => {};
	export let onLeave = () => {};

	$: tabs = textTabsOf(kind, record);
	$: textPanels = tabs.filter((tab) => tab.key !== "Retests");
	$: mine = fixOn(fix, kind, record);
	$: fixTab = textTabOf(kind, mine?.item);

	let active = null;
	$: if (!tabs.some((tab) => tab.key === active)) active = tabs[0].key;
	// A fix that starts on a text (a click, Add, arriving on it) shows its tab.
	$: follow(fixTab, mine?.seq);
	function follow(tab) {
		if (tab) active = tab;
	}
</script>

<section class="logbook-texts">
	<div class="mb-2 flex h-8 items-center gap-1 border-b border-surface-500/30 text-xs" role="tablist">
		{#each tabs as tab (tab.key)}
			<button
				type="button"
				role="tab"
				aria-selected={active === tab.key}
				data-text-tab={tab.key}
				data-missing={tab.missing || undefined}
				title={tab.missing ? `${tab.label} missing` : tab.label}
				class="relative flex h-full items-center gap-1 px-3 first:pl-0 {active === tab.key ? 'font-bold' : 'opacity-70 hover:opacity-100'}"
				on:click={() => (active = tab.key)}
			>
				{tab.label}
				{#if tab.missing}<AlertTriangle size={11} class="text-warning-700 dark:text-warning-400" />{/if}
				{#if tab.key === "Findings"}<span class="text-3xs font-normal tabular-nums opacity-60">{links.length}</span>{:else if tab.count != null}<span class="text-3xs font-normal tabular-nums text-dim-60" data-retest-tab-count>{tab.count}</span>{/if}
				{#if active === tab.key}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
			</button>
		{/each}
	</div>
	<div class="logbook-text-panels grid" class:hidden={active === "Retests"}>
		{#each textPanels as tab (tab.key)}
			<div
				class="min-w-0 [grid-area:1/1] {active === tab.key ? '' : 'invisible'}"
				role="tabpanel"
				aria-hidden={active !== tab.key}
				data-item={tab.key}
				data-text-panel={tab.key}
			>
				{#if tab.key === "Findings"}
					<LinkedRecords {store} {kind} {links} {wide} {onOpen} />
				{:else}
					<RecordText
						{store}
						{testCases}
						{onSave}
						{onLeave}
						fix={fixTab === tab.key ? mine : null}
						itemKey={tab.key}
						label={tab.label}
						text={record[tab.key] ?? ""}
						markdown={tab.markdown}
						artifacts={record.Artifacts ?? []}
						editable={tab.editable}
						required={tab.missing}
					/>
				{/if}
			</div>
		{/each}
	</div>
	{#if active === "Retests"}
		<div class="min-w-0" role="tabpanel" data-item="Retests" data-text-panel="Retests">
			<RetestsSection {store} finding={record} {width} />
		</div>
	{/if}
</section>
