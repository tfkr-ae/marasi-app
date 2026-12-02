<script>
	// The record's required texts (a finding's writeup and treatment plan, a
	// test case's note). The chip row above counts them with every other
	// required item; the CVSS score, test case and category are chips, and
	// linked requests sit in the evidence. Every row is one height. A
	// missing item has a filled Add, a filled one a quiet edit icon;
	// either opens the item's inline fix under its row. Text cut short at two
	// lines expands in place, read-only, from a click on it or its chevron.
	import { createEventDispatcher } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { AlertTriangle, Check, ChevronDown, ChevronUp, Pencil } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import InlineFix from "./InlineFix.svelte";
	import { checklistOf } from "./recordPlaces.js";

	/** "finding" or "testCase". */
	export let kind;
	export let record;
	/** Every test case, to name a finding's. */
	export let testCases = [];
	/** The Logbook store, for the inline fix. */
	export let store = null;
	/** The open inline fix, or null. */
	export let fix = null;

	const dispatch = createEventDispatcher();
	$: primary = primaryVariant($modeCurrent);
	$: fixing = fix && fix.kind === kind && String(fix.id) === String(record.ID) ? fix.item : null;
	$: groups = checklistOf(kind, record).groups;

	/** The item read in full, or null; one at a time, and none on another record. */
	let expanded = null;
	/** Items whose text runs past two lines. */
	let clipped = {};
	let shownID = record?.ID;
	$: if (String(record?.ID) !== String(shownID)) {
		shownID = record?.ID;
		expanded = null;
		clipped = {};
	}
	$: if (expanded && expanded === fixing) expanded = null;

	function toggle(key) {
		expanded = expanded === key ? null : key;
	}

	// Watches a clamped paragraph and marks its item when the text overflows.
	function clamp(node, key) {
		let current = key;
		const measure = () => {
			if (expanded === current) return;
			const over = node.scrollHeight > node.clientHeight + 1;
			if (!!clipped[current] !== over) clipped = { ...clipped, [current]: over };
		};
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		measure();
		return {
			update(next) {
				current = next;
				measure();
			},
			destroy: () => observer.disconnect(),
		};
	}

	const valueOf = (key) => record[key] ?? "";
</script>

<div class="logbook-checklist space-y-4">
	{#each groups as [group, items] (group)}
		<div>
			<div class="mb-1.5 text-3xs font-bold uppercase tracking-wider opacity-50">{group}</div>
			<div class="divide-y divide-surface-500/20 ring-1 ring-surface-500/25">
				{#each items as item (item.key)}
					{@const value = valueOf(item.key)}
					<div class={item.key === fixing ? "bg-primary-500/5 shadow-[inset_3px_0_0] shadow-primary-500" : ""}>
					<div
						data-item={item.key}
						data-focused={item.key === fixing || undefined}
						class="checklist-row grid {expanded === item.key ? 'min-h-12' : 'h-12'} grid-cols-[9.375rem_minmax(0,1fr)_auto] items-center gap-3 px-3"
					>
						<div class="flex items-center gap-2 text-2xs font-semibold {expanded === item.key ? 'self-start pt-4' : ''}">
							{#if item.done}<Check size={13} class="flex-none text-success-600 dark:text-success-500" />
							{:else}<AlertTriangle size={13} class="flex-none text-warning-800 dark:text-warning-500" />{/if}
							<span class="whitespace-nowrap">{item.label}</span>
						</div>
						<div class="min-w-0">
							{#if !item.done}
								<p class="text-2xs font-semibold text-warning-800 dark:text-warning-400">Missing</p>
							{:else if expanded === item.key}
								<p class="whitespace-pre-wrap break-words py-3 text-xs leading-relaxed" data-expanded={item.key}>{value}</p>
							{:else if clipped[item.key]}
								<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
								<p
									class="line-clamp-2 cursor-pointer whitespace-pre-line text-xs leading-snug"
									title="Click to read in full"
									use:clamp={item.key}
									on:click={() => toggle(item.key)}
								>
									{value}
								</p>
							{:else}
								<p class="line-clamp-2 whitespace-pre-line text-xs leading-snug" use:clamp={item.key}>{value}</p>
							{/if}
						</div>
						<div class="flex w-16 items-center justify-end gap-0.5 {expanded === item.key ? 'self-start pt-2.5' : ''}">
							{#if item.done && (clipped[item.key] || expanded === item.key) && fixing !== item.key}
								<button
									type="button"
									class="p-1 opacity-50 hover:opacity-100"
									title={expanded === item.key ? "Collapse" : "Expand"}
									aria-label="{expanded === item.key ? 'Collapse' : 'Expand'} {item.label.toLowerCase()}"
									aria-expanded={expanded === item.key}
									data-expand={item.key}
									on:click={() => toggle(item.key)}
									>{#if expanded === item.key}<ChevronUp size={12} />{:else}<ChevronDown size={12} />{/if}</button
								>
							{/if}
							{#if store && fixing !== item.key}
								{#if item.done}
									<button
										type="button"
										class="p-1 opacity-50 hover:opacity-100"
										title="Edit {item.label.toLowerCase()}"
										aria-label="Edit {item.label.toLowerCase()}"
										data-fix-open={item.key}
										on:click={() => store.startFix(item.key)}><Pencil size={12} /></button
									>
								{:else}
									<button
										type="button"
										class="btn btn-sm px-2.5 py-0.5 text-2xs {primary}"
										data-fix-open={item.key}
										on:click={() => store.startFix(item.key)}>Add</button
									>
								{/if}
							{/if}
						</div>
					</div>
					{#if fixing === item.key}
						<InlineFix {store} {fix} {testCases} on:save={() => dispatch("save")} on:leave={() => dispatch("leave")} />
					{/if}
					</div>
				{/each}
			</div>
		</div>
	{/each}
</div>

<style>
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* The Logbook record view on a narrow mobile screen: the title takes its own
	   row above Back and the actions, and a checklist row puts its value
	   under the label, at full width, with its button beside the label. */
	@media (max-width: 40rem) {
		:global(html.mobile .checklist-row) {
			grid-template-columns: minmax(0, 1fr) auto;
			height: auto;
			min-height: 3rem;
			row-gap: 0.25rem;
			padding-top: 0.5rem;
			padding-bottom: 0.5rem;
		}
		:global(html.mobile .checklist-row > :nth-child(2)) {
			grid-column: 1 / -1;
			grid-row: 2;
		}
		:global(html.mobile .checklist-row > :nth-child(2):empty) {
			display: none;
		}
	}
</style>
