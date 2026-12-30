<script>
	// The Logbook dock: the title with how many records show, + Finding and
	// + Test case, the status toggle, then an outline of the records the
	// filters list. Each section has its own grouping and expand or collapse
	// all; a group only folds, and a record opens.
	import {
		BookCheck,
		ChevronDown,
		ChevronRight,
		ChevronsDownUp,
		ChevronsUpDown,
		Plus,
		ShieldAlert,
	} from "lucide-svelte";
	import GroupPicker from "./GroupPicker.svelte";
	import DockHeader from "../dock/DockHeader.svelte";
	import { RETEST_BADGE } from "./retestColors.js";
	import { SEVERITY_MARK } from "./severityColors.js";
	import { anyStatusOf, completenessOf, groupsOf, latestRetestOf } from "../../stores/logbookStore";

	export let store;
	export let onOpen = (kind, id) => {};
	/** A right-click or long press on a record: (event, kind, record). */
	export let onMenu = (event, kind, record) => {};
	export let onNewFinding = () => {};
	export let onNewTestCase = () => {};
	/** The outline's search, the same filter as the toolbar's search. */
	export let searchInput = null;

	const FINDING_GROUPS = [
		["severity", "Severity"],
		["none", "No grouping"],
	];
	const TEST_CASE_GROUPS = [
		["category", "Category"],
		["tag", "Tag"],
		["none", "No grouping"],
	];

	// Folded groups, by section and group key.
	let closed = new Set();

	$: state = $store;
	$: groups = groupsOf(state);
	$: any = anyStatusOf(state);
	let lastAnyRef = null;
	let statusCounts = { all: 0, progress: 0, done: 0 };
	$: if (any !== lastAnyRef) {
		lastAnyRef = any;
		let progress = 0;
		let done = 0;
		for (const [kind, list] of [
			["finding", any.findings],
			["testCase", any.testCases],
		]) {
			for (const r of list) {
				if (completenessOf(kind, r).status === "done") done++;
				else progress++;
			}
		}
		statusCounts = { all: progress + done, progress, done };
	}
	$: shown = statusCounts[state.filters.status];
	$: total = state.findings.length + state.testCases.length;
	let lastSectionDeps = null;
	let sections = [];
	$: if (
		!lastSectionDeps ||
		lastSectionDeps.groups !== groups ||
		lastSectionDeps.findingsBy !== state.grouping.findings ||
		lastSectionDeps.testCasesBy !== state.grouping.testCases
	) {
		lastSectionDeps = { groups, findingsBy: state.grouping.findings, testCasesBy: state.grouping.testCases };
		sections = [
			{
				key: "findings",
				title: "Findings",
				icon: ShieldAlert,
				kind: "finding",
				by: state.grouping.findings,
				options: FINDING_GROUPS,
				groups: groups.findings,
			},
			{
				key: "testCases",
				title: "Test cases",
				icon: BookCheck,
				kind: "testCase",
				by: state.grouping.testCases,
				options: TEST_CASE_GROUPS,
				groups: groups.testCases,
			},
		]
			.map((s) => ({ ...s, count: new Set(s.groups.flatMap((g) => g.items.map((r) => r.ID))).size }))
			.filter((s) => s.count);
	}

	const groupKey = (section, group) => `${section.key}:${group.key}`;
	const sectionOpen = (section, closed) => section.groups.some((g) => !closed.has(groupKey(section, g)));

	function toggleSection(section) {
		const next = new Set(closed);
		const open = sectionOpen(section, closed);
		for (const g of section.groups) open ? next.add(groupKey(section, g)) : next.delete(groupKey(section, g));
		closed = next;
	}

	const groupKeys = () => sections.flatMap((section) => section.groups.map((group) => groupKey(section, group)));

	function toggleGroup(key) {
		const next = new Set(closed);
		next.has(key) ? next.delete(key) : next.add(key);
		closed = next;
	}

	const isOpenRecord = (kind, id) => state.open?.kind === kind && state.open?.id === id;
	/** Which section's Group by menu is open, by section key. */
	let pickerOpen = {};
</script>

<div class="logbook-outline flex h-full min-h-0 flex-col text-xs">
	<DockHeader
		title="Logbook"
		count={shown === total ? total : `${shown} of ${total}`}
		searchValue={state.filters.q}
		searchPlaceholder="Search the Logbook"
		searchLabel="Search the outline"
		onSearch={(value) => store.setQuery(value)}
		bind:searchInput
		actions={[
			{ label: "Finding", id: "logbookNewFinding", title: "New finding", icon: Plus, onClick: onNewFinding },
			{ label: "Test case", id: "logbookNewTestCase", title: "New test case", icon: Plus, tone: "tertiary", onClick: onNewTestCase },
		]}
		tools={[
			{ label: "Expand all", icon: ChevronsUpDown, disabled: !sections.length, onClick: () => (closed = new Set()) },
			{ label: "Collapse all", icon: ChevronsDownUp, disabled: !sections.length, onClick: () => (closed = new Set(groupKeys())) },
		]}
		segments={{
			label: "Status",
			class: "logbook-status",
			value: state.filters.status,
			onChange: (status) => store.setStatus(status),
			options: [
				{ key: "all", label: "All", count: statusCounts.all },
				{ key: "progress", label: "In progress", count: statusCounts.progress },
				{ key: "done", label: "Done", count: statusCounts.done },
			],
		}}
	/>
	<div class="lp-scroll min-h-0 flex-1 overflow-auto pb-16" role="tree">
		{#each sections as section (section.key)}
			{@const open = sectionOpen(section, closed)}
			<div
				class="sticky top-0 {pickerOpen[section.key] ? 'z-20' : 'z-10'} flex h-8 items-center gap-2 border-b border-surface-500/20 bg-surface-100 pl-3 pr-2 text-2xs font-semibold dark:bg-surface-800"
			>
				<svelte:component this={section.icon} size={12} class="opacity-60" />
				<span>{section.title}</span>
				<span class="flex-1 font-normal opacity-60">{section.count}</span>
				<!-- Its menu sits in this sticky header, so the header rises while it
				     is open, or the next section's header paints over the menu. -->
				<GroupPicker
					bind:open={pickerOpen[section.key]}
					options={section.options}
					value={section.by}
					onChange={(by) => store.setGrouping(section.key, by)}
				/>
				<button
					class="p-1 opacity-60 hover:opacity-100 {section.by === 'none' ? 'invisible' : ''}"
					title={open ? "Collapse all" : "Expand all"}
					aria-label={open ? `Collapse all ${section.title.toLowerCase()}` : `Expand all ${section.title.toLowerCase()}`}
					on:click={() => toggleSection(section)}
				>
					{#if open}<ChevronsDownUp size={13} />{:else}<ChevronsUpDown size={13} />{/if}
				</button>
			</div>
			{#each section.groups as group (group.key)}
				{@const key = groupKey(section, group)}
				{@const groupOpen = group.title === null || !closed.has(key)}
				{#if group.title !== null}
					<button
						class="flex h-8 w-full items-center gap-2 pl-2 pr-3 text-left hover:bg-surface-200/70 dark:hover:bg-surface-700/60"
						aria-expanded={groupOpen}
						on:click={() => toggleGroup(key)}
					>
						{#if groupOpen}<ChevronDown size={12} class="flex-none opacity-60" />{:else}<ChevronRight
								size={12}
								class="flex-none opacity-60"
							/>{/if}
						{#if section.by === "severity"}<span
								class="h-2.5 w-2.5 flex-none {SEVERITY_MARK[group.key] ?? 'bg-surface-400'}"
							></span>{/if}
						<span class="min-w-0 flex-1 truncate {section.by === 'tag' && group.key !== '#none' ? 'font-mono text-2xs' : ''}"
							>{group.title}</span
						><span class="text-2xs opacity-60">{group.items.length}</span>
					</button>
				{/if}
				{#if groupOpen}
					{#each group.items as record (record.ID)}
						{@const on = isOpenRecord(section.kind, record.ID)}
						{@const latestRetest = section.kind === "finding" ? latestRetestOf(record) : null}
						<button
							class="relative flex h-7 w-full items-center gap-2 {group.title === null
								? 'pl-4'
								: 'pl-9'} pr-3 text-left text-2xs {on
								? 'bg-primary-500/20'
								: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
							aria-current={on ? "true" : undefined}
							data-dock-pick
							on:click={() => onOpen(section.kind, record.ID)}
							on:contextmenu={(event) => onMenu(event, section.kind, record)}
						>
							{#if on}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
							{#if group.title === null && section.kind === "finding"}<span
									class="h-2 w-2 flex-none {SEVERITY_MARK[record.Severity] ?? 'bg-surface-400'}"
									title={record.Severity || "No severity"}
								></span>{/if}
							<span class="min-w-0 flex-1 truncate">{record.Title}</span>
							{#if latestRetest}<span
									class="logbook-retest-badge badge flex-none px-1.5 py-0 text-3xs leading-4 font-semibold {RETEST_BADGE[latestRetest.Status] ?? 'variant-soft'}"
									data-retest-badge={latestRetest.Status}
									title="Latest retest: {latestRetest.Status}"
								>{latestRetest.Status}</span>{/if}
							{#if completenessOf(section.kind, record).status !== "done"}<span
									class="h-1.5 w-1.5 flex-none rounded-full bg-warning-500"
									title="In progress"
								></span>{/if}
						</button>
					{/each}
				{/if}
			{/each}
		{:else}
			<p class="p-8 text-center text-2xs opacity-60">{total ? "Nothing matches" : "Nothing yet"}</p>
		{/each}
	</div>
</div>
