<script>
	// The Logbook's list: severity cards, then findings and test cases side
	// by side. A record missing a required item has a quiet mark that names
	// what is missing on hover. A severity card filters by severity (and
	// narrows to findings); the Test cases card narrows to test cases. Test
	// cases group as the outline groups them.
	import { AlertTriangle, BookCheck, ShieldAlert } from "lucide-svelte";
	import { RETEST_BADGE } from "./retestColors.js";
	import { SEVERITY_BADGE, SEVERITY_MARK } from "./severityColors.js";
	import { readinessOf } from "./recordPlaces.js";
	import {
		SEVERITIES,
		filteredOf,
		groupsOf,
		latestRetestOf,
		severityCountsOf,
	} from "../../stores/logbookStore";

	export let store;
	export let onOpen = (kind, id) => {};
	/** A right-click or long press on a record: (event, kind, record). */
	export let onMenu = (event, kind, record) => {};

	$: state = $store;
	$: filters = state.filters;
	$: listed = filteredOf(state);
	$: findings = listed.findings;
	$: testCases = listed.testCases;
	$: testCaseGroups = groupsOf(state).testCases;
	$: counts = severityCountsOf(state);
	$: testCaseById = new Map(state.testCases.map((t) => [t.ID, t]));
	$: findingsByTestCase = (() => {
		const byId = new Map();
		for (let i = 0; i < state.findings.length; i++) {
			const f = state.findings[i];
			if (!f.TestCaseID) continue;
			let list = byId.get(f.TestCaseID);
			if (!list) {
				list = [];
				byId.set(f.TestCaseID, list);
			}
			list.push(f);
		}
		for (const list of byId.values()) {
			if (list.length > 1) list.sort((a, b) => rank(a) - rank(b));
		}
		return byId;
	})();

	const missingOf = (kind, record) => readinessOf(kind, record).missing.map((label) => label.toLowerCase());
	const rank = (f) => SEVERITIES.indexOf(f.Severity);

	function toggleSeverity(severity) {
		const on = filters.severities.includes(severity);
		store.setSeverities(on ? filters.severities.filter((s) => s !== severity) : [...filters.severities, severity]);
	}

	const card = (on, dim) =>
		`flex-1 py-2 text-center ring-1 transition-colors ${
			on ? "bg-primary-500/15 ring-primary-500/50" : "ring-surface-500/20 hover:bg-surface-200/50 dark:hover:bg-surface-800/60"
		} ${dim ? "opacity-40" : ""}`;
	const row =
		"flex h-9 w-full items-center gap-2 border-t border-surface-500/15 px-3 text-left hover:bg-surface-200/50 dark:hover:bg-surface-800/60";
</script>

<div class="logbook-summary h-full overflow-auto pb-20">
	<div class="space-y-5 px-5 py-4">
		{#if filters.kind !== "testCases"}
			<div class="logbook-cards flex gap-2">
				{#each SEVERITIES as severity}
					{@const on = filters.severities.includes(severity)}
					<button
						class="logbook-severity-card {card(on, filters.severities.length && !on)}"
						aria-pressed={on}
						on:click={() => toggleSeverity(severity)}
					>
						<div class="text-base font-bold tabular-nums">{counts[severity]}</div>
						<div class="flex items-center justify-center gap-1 text-3xs text-dim-70">
							<span class="h-2 w-2 {SEVERITY_MARK[severity]}"></span>{severity}
						</div>
					</button>
				{/each}
				{#if filters.kind === "all"}
					<button class="logbook-test-cases-card {card(false, false)}" on:click={() => store.setKind("testCases")}>
						<div class="text-base font-bold tabular-nums">{testCases.length}</div>
						<div class="text-3xs text-dim-70">Test cases</div>
					</button>
				{/if}
			</div>
		{/if}
		<div class="grid items-start gap-5 {findings.length && testCases.length ? 'xl:grid-cols-[3fr_2fr]' : ''}">
			{#if findings.length}
				<section class="logbook-summary-findings min-w-0 ring-1 ring-surface-500/20">
					<h2 class="flex h-9 items-center gap-2 px-3 text-sm font-bold">
						<ShieldAlert size={14} class="text-primary-500" />Findings
						<span class="text-2xs font-normal text-dim-60">{findings.length}</span>
					</h2>
					{#each findings as finding (finding.ID)}
						{@const missing = missingOf("finding", finding)}
						{@const latestRetest = latestRetestOf(finding)}
						<button class={row} on:click={() => onOpen("finding", finding.ID)} on:contextmenu={(event) => onMenu(event, "finding", finding)}>
							<span class="w-[5.375rem] flex-none"
								><span
									class="badge px-1.5 py-0.5 text-3xs font-bold {SEVERITY_BADGE[finding.Severity] ??
										'variant-soft'}">{finding.Severity || "None"}</span
								></span
							>
							<span class="min-w-0 flex-1 truncate text-xs font-semibold" title={finding.Title}>{finding.Title}</span>
							{#if latestRetest}<span
									class="logbook-retest-badge badge flex-none px-1.5 py-0.5 text-3xs font-semibold {RETEST_BADGE[latestRetest.Status] ?? 'variant-soft'}"
									data-retest-badge={latestRetest.Status}
									title="Latest retest: {latestRetest.Status}"
								>{latestRetest.Status}</span>{/if}
							{#if missing.length}<span class="logbook-missing flex-none" title="Missing {missing.join(', ')}"
									><AlertTriangle size={12} class="text-warning-800 dark:text-warning-500" /></span
								>{/if}
							<span class="w-8 flex-none text-right font-mono text-2xs tabular-nums text-dim-80"
								>{finding.CVSSVector ? Number(finding.CVSSScore).toFixed(1) : ""}</span
							>
							<span class="w-[26%] flex-none truncate text-2xs text-dim-60"
								>{testCaseById.get(finding.TestCaseID)?.Title ?? ""}</span
							>
						</button>
					{/each}
				</section>
			{/if}
			{#if testCases.length}
				<section class="logbook-summary-test-cases min-w-0 ring-1 ring-surface-500/20">
					<h2 class="flex h-9 items-center gap-2 px-3 text-sm font-bold">
						<BookCheck size={14} class="text-tertiary-500" />Test cases
						<span class="text-2xs font-normal text-dim-60">{testCases.length}</span>
					</h2>
					{#each testCaseGroups as group (group.key)}
						{#if group.title !== null}
							<div
								class="flex h-7 items-center border-t border-surface-500/15 bg-surface-100/70 px-3 text-2xs font-semibold opacity-80 dark:bg-surface-800/50 {state.grouping.testCases === 'tag' &&
								group.key !== '#none'
									? 'font-mono'
									: ''}"
							>
								{group.title}
							</div>
						{/if}
						{#each group.items as testCase (testCase.ID)}
							{@const missing = missingOf("testCase", testCase)}
							<button class={row} on:click={() => onOpen("testCase", testCase.ID)} on:contextmenu={(event) => onMenu(event, "testCase", testCase)}>
								<span class="min-w-0 flex-1 truncate text-xs font-semibold" title={testCase.Title}
									>{testCase.Title}</span
								>
								{#if missing.length}<span class="logbook-missing flex-none" title="Missing {missing.join(', ')}"
										><AlertTriangle size={12} class="text-warning-800 dark:text-warning-500" /></span
									>{/if}
								<span class="w-[30%] flex-none truncate font-mono text-2xs text-dim-60"
									>{(testCase.Tags ?? []).join(" · ")}</span
								>
								<span class="flex w-14 flex-none justify-end gap-0.5"
									>{#each findingsByTestCase.get(testCase.ID) ?? [] as f (f.ID)}<span
											class="h-2.5 w-2.5 {SEVERITY_MARK[f.Severity] ?? 'bg-surface-400'}"
											title="{f.Severity}: {f.Title}"
										></span>{/each}</span
								>
							</button>
						{/each}
					{/each}
				</section>
			{/if}
		</div>
		{#if !findings.length && !testCases.length}
			<p class="py-16 text-center text-2xs text-dim-60">
				{state.findings.length + state.testCases.length ? "Nothing matches" : "No findings or test cases yet"}
			</p>
		{/if}
	</div>
</div>

<style>
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* The mobile Logbook summary, short of room (the outline open): the severity
	   and test case cards go three to a row, so a long name (Informational)
	   keeps its margin inside the card. */
	:global(html.mobile .logbook-summary) {
		container-type: inline-size;
	}
	:global(html.mobile .logbook-cards > button) {
		padding-left: 0.5rem;
		padding-right: 0.5rem;
	}
	/* The Logbook summary's lists on a narrow mobile screen: a finding's title
	   keeps the room, its severity badge takes only its own width, and its
	   test case (or a test case's tags) goes to a second line, or nowhere when
	   there is none. */
	@media (max-width: 40rem) {
		:global(html.mobile .logbook-summary-findings > button),
		:global(html.mobile .logbook-summary-test-cases > button) {
			flex-wrap: wrap;
			height: auto;
			min-height: 2.25rem;
			row-gap: 0.125rem;
			padding-top: 0.375rem;
			padding-bottom: 0.375rem;
		}
		:global(html.mobile .logbook-summary-findings > button > span:first-child) {
			width: auto;
		}
		:global(html.mobile .logbook-summary-findings > button > span:last-child),
		:global(html.mobile .logbook-summary-test-cases > button > span:nth-last-child(2)) {
			order: 1;
			flex: 1 0 100%;
			width: auto;
		}
		:global(html.mobile .logbook-summary-findings > button > span:last-child:empty),
		:global(html.mobile .logbook-summary-test-cases > button > span:nth-last-child(2):empty) {
			display: none;
		}
		:global(html.mobile .logbook-summary-findings > button > span:nth-child(2)),
		:global(html.mobile .logbook-summary-test-cases > button > span:first-child) {
			white-space: normal;
			overflow: visible;
		}
		:global(html.mobile .logbook-summary-findings > button > span:empty),
		:global(html.mobile .logbook-summary-test-cases > button > span:empty) {
			display: none;
		}
	}

	@container (max-width: 40rem) {
		:global(html.mobile .logbook-cards) {
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>
