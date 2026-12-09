<script>
	// The scope rules table: On, Rule, Owner, Note and a narrow "decides"
	// column, under one header row per section (Exclude, Include, Global),
	// each with its count and a fold. The scope store gives the sections,
	// filtered and sorted. At phone width (phoneWidth) each rule is a
	// two-line row instead (the pattern, then owner · note) with a
	// finger-sized On box and a chevron, under taller pinned section headers.
	import { ChevronDown, ChevronRight, Globe } from "lucide-svelte";
	import { phoneWidth } from "../platform.js";
	import RulePattern from "./RulePattern.svelte";

	/** [{key, title, rules}], as the scope store's `sections` */
	export let sections = [];
	/** The id of the rule that decided the last test, if any. */
	export let decidingId = null;
	/**
	 * (rule, enabled) => Promise; until given, the On checkboxes only show.
	 * When it rejects, the box goes back to the rule's state.
	 */
	export let onToggle = null;
	/** (rule) => void, a row's click; until given, rows only show. */
	export let onOpen = null;
	/** (rule) => the On box's tooltip and label. */
	export let toggleTitle = (rule) => (rule.enabled ? "On" : "Off");
	/** Sections folded at first. */
	export let folded = ["global"];

	let closed = new Set(folded);
	function fold(key) {
		const next = new Set(closed);
		next.has(key) ? next.delete(key) : next.add(key);
		closed = next;
	}

	// A refused toggle leaves the rule as it was, so nothing redraws the box.
	async function toggle(rule, box) {
		try {
			await onToggle(rule, box.checked);
		} catch {
			box.checked = rule.enabled;
		}
	}

	const head = "px-2 text-left font-semibold";
	const square = (action) => (action === "include" ? "bg-success-500" : "bg-error-500");
	const actionLabel = (action) => (action === "include" ? "Include" : "Exclude");
</script>

{#if $phoneWidth}
	<div class="text-xs" data-testid="scope-rules">
		{#each sections as section (section.key)}
			{@const open = !closed.has(section.key)}
			<div data-section={section.key}>
				<div class="sticky top-0 z-10 flex h-10 items-center gap-2 border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
					<button type="button" class="flex h-full min-w-0 flex-1 items-center gap-2 font-semibold" aria-expanded={open} on:click={() => fold(section.key)}>
						{#if open}<ChevronDown size={14} class="text-dim-60" />{:else}<ChevronRight size={14} class="text-dim-60" />{/if}
						<span class="flex w-3.5 flex-none justify-center">
							{#if section.key === "global"}<Globe size={14} class="text-dim-70" />{:else}<span class="h-2.5 w-2.5 {square(section.key)}"></span>{/if}
						</span>
						{section.title}<span class="font-normal text-dim-60">{section.rules.length}</span>
					</button>
					<slot name="section-actions" {section} />
				</div>
				{#if open}
					{#each section.rules as rule (rule.id)}
						{@const decides = decidingId === rule.id}
						<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
						<div
							class="relative flex min-h-[3.25rem] items-center gap-3 border-b border-surface-300/50 px-3 dark:border-surface-700/60 {decides ? 'bg-primary-500/20' : 'active:bg-surface-100 dark:active:bg-surface-800'}"
							data-rule-id={rule.id}
							on:click={() => onOpen?.(rule)}
						>
							{#if decides}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
							<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
							<label class="-m-2 flex flex-none p-2" on:click|stopPropagation>
								<input
									type="checkbox"
									class="checkbox h-5 w-5 rounded-none"
									checked={rule.enabled}
									disabled={!onToggle}
									title={toggleTitle(rule)}
									aria-label={toggleTitle(rule)}
									on:change={(e) => toggle(rule, e.currentTarget)}
								/>
							</label>
							<div class="min-w-0 flex-1 py-2 {rule.enabled ? '' : 'text-dim-40'}">
								<p class="truncate">
									{#if section.key === "global"}<span class="mr-1.5 inline-block h-1.5 w-1.5 align-middle {square(rule.action)}" title={actionLabel(rule.action)}></span>{/if}<RulePattern pattern={rule.pattern} />
								</p>
								<p class="truncate text-2xs {rule.enabled ? 'text-dim-60' : ''}">
									<span class={rule.orphaned ? "text-warning-700 dark:text-warning-400" : ""}>{rule.ownerLabel}</span>{#if rule.note}&nbsp;·&nbsp;{rule.note}{/if}
								</p>
							</div>
							{#if decides}<span class="flex-none text-3xs font-semibold text-primary-500">decides</span>{/if}
							{#if onOpen}<ChevronRight size={14} class="flex-none text-dim-40" />{/if}
						</div>
					{/each}
					{#if !section.rules.length}<p class="px-10 py-3 text-2xs text-dim-50">None</p>{/if}
				{/if}
			</div>
		{/each}
	</div>
{:else}
	<table class="w-full table-fixed text-2xs" data-testid="scope-rules">
		<colgroup><col class="w-9" /><col class="w-[40%]" /><col class="w-32" /><col /><col class="w-16" /></colgroup>
		<thead class="sticky top-0 z-10 border-b border-primary-500 bg-surface-100 dark:bg-surface-800">
			<tr class="h-6"><th class={head}><span class="sr-only">On</span></th><th class={head}>Rule</th><th class={head}>Owner</th><th class={head}>Note</th><th><span class="sr-only">Decides</span></th></tr>
		</thead>
		{#each sections as section (section.key)}
			{@const open = !closed.has(section.key)}
			<tbody data-section={section.key}>
				<tr class="h-7 border-b border-surface-500/20 bg-surface-100/60 dark:bg-surface-800/60">
					<td colspan="5" class="px-2">
						<div class="flex items-center gap-2">
							<button type="button" class="flex items-center gap-1.5 font-semibold" aria-expanded={open} on:click={() => fold(section.key)}>
								{#if open}<ChevronDown size={12} class="text-dim-60" />{:else}<ChevronRight size={12} class="text-dim-60" />{/if}
								<span class="flex w-3 flex-none justify-center">
									{#if section.key === "global"}<Globe size={12} class="text-dim-70" />{:else}<span class="h-2 w-2 {square(section.key)}"></span>{/if}
								</span>
								{section.title}<span class="font-normal text-dim-60">{section.rules.length}</span>
							</button>
							<span class="flex-1"></span>
							<slot name="section-actions" {section} />
						</div>
					</td>
				</tr>
				{#if open}
					{#each section.rules as rule (rule.id)}
						{@const decides = decidingId === rule.id}
						<tr class="h-[22px] {onOpen ? 'cursor-pointer' : 'cursor-default'} border-b border-surface-300/50 dark:border-surface-700/60 {rule.enabled ? '' : 'text-dim-40'} {decides ? 'bg-primary-500/20' : 'hover:bg-surface-100 dark:hover:bg-surface-800'}" data-rule-id={rule.id} on:click={() => onOpen?.(rule)}>
							<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
							<td class="relative px-2" on:click|stopPropagation>
								{#if decides}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
								<input
									type="checkbox"
									class="checkbox h-3.5 w-3.5 rounded-none"
									checked={rule.enabled}
									disabled={!onToggle}
									title={toggleTitle(rule)}
									aria-label={toggleTitle(rule)}
									on:change={(e) => toggle(rule, e.currentTarget)}
								/>
							</td>
							<td class="truncate px-2 text-xs">
								{#if section.key === "global"}<span class="mr-1.5 inline-block h-1.5 w-1.5 align-middle {square(rule.action)}" title={actionLabel(rule.action)}></span>{/if}<RulePattern pattern={rule.pattern} />
							</td>
							<td class="truncate px-2 {rule.orphaned ? 'text-warning-700 dark:text-warning-400' : 'text-dim-60'}">{rule.ownerLabel}</td>
							<td class="truncate px-2 text-dim-60" title={rule.note}>{rule.note}</td>
							<td class="px-2 text-right">{#if decides}<span class="text-3xs font-semibold text-primary-500">decides</span>{/if}</td>
						</tr>
					{/each}
					{#if !section.rules.length}<tr><td colspan="5" class="px-8 py-2 text-dim-50">None</td></tr>{/if}
				{/if}
			</tbody>
		{/each}
	</table>
{/if}
