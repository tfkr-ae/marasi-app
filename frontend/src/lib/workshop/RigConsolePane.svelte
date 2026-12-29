<script>
	// Workshop → Rigs Unified Console:
	// Chronologically merges `rig.log` (Lua logs), live `rig.event` (emitted rig
	// events), and device-local `interfaceLogs` with `All | Lua | Events | Interface`
	// source filter pills, Clear action, auto-scroll, and wrapped rows (zero
	// horizontal scroll).
	import { afterUpdate, beforeUpdate } from "svelte";
	import { getModalStore } from "@skeletonlabs/skeleton";
	import { Trash2 } from "lucide-svelte";
	import { shortTime } from "../launchpad/format.js";
	import { confirmModal } from "../modals.js";
	import { interfaceLogs } from "../../stores/interfaceLogsStore.js";
	import { rigEvents } from "../../stores/rigEventsStore.js";
	import { CONSOLE_FILTERS, mergeConsoleEntries } from "./rigConsole.js";

	export let rig;

	const modalStore = getModalStore();
	const NEAR_END_PX = 24;

	let filter = "all"; // "all" | "lua" | "event" | "interface"
	let clearedByRig = {};
	let listEl;
	let atEnd = true;

	beforeUpdate(() => {
		if (listEl) atEnd = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < NEAR_END_PX;
	});
	afterUpdate(() => {
		if (listEl && atEnd) listEl.scrollTop = listEl.scrollHeight;
	});

	$: clearedKeys = rig?.id ? clearedByRig[rig.id] ?? null : null;
	$: merged = mergeConsoleEntries({
		luaLogs: rig?.logs ?? [],
		rigEvents: rig?.id ? $rigEvents[rig.id] ?? [] : [],
		interfaceLogs: rig?.id ? $interfaceLogs[rig.id] ?? [] : [],
		filter,
		clearedKeys,
	});

	function clearConsole() {
		if (!rig?.id || merged.entries.length === 0) return;
		const rigId = rig.id;
		const snapshotKeys = merged.entries.map((entry) => entry.key);
		modalStore.trigger(
			confirmModal({
				title: "Clear console",
				body: "Clear console output for this rig?",
				buttonTextConfirm: "Clear",
				response: (confirmed) => {
					if (!confirmed) return;
					const nextSet = new Set(clearedByRig[rigId] ?? []);
					for (const key of snapshotKeys) nextSet.add(key);
					clearedByRig = { ...clearedByRig, [rigId]: nextSet };
					rigEvents.clearRig(rigId);
				},
			}),
		);
	}

	const TAG_CLASS = {
		error: "text-error-600 dark:text-error-400",
		warn: "text-warning-800 dark:text-warning-400",
		event: "text-tertiary-700 dark:text-tertiary-400",
		interface: "text-primary-600 dark:text-primary-400",
		info: "text-dim-70",
	};

	function badgeFor(row) {
		if (row.category === "event") return { label: "EVT", tone: TAG_CLASS.event };
		if (row.category === "interface") {
			const tone = row.level === "error" ? TAG_CLASS.error : row.level === "warn" ? TAG_CLASS.warn : TAG_CLASS.interface;
			return { label: row.level === "error" ? "UI ERR" : row.level === "warn" ? "UI WARN" : "UI", tone };
		}
		const tone = row.level === "error" ? TAG_CLASS.error : row.level === "warn" ? TAG_CLASS.warn : TAG_CLASS.info;
		return { label: row.level === "error" ? "LUA ERR" : row.level === "warn" ? "LUA WARN" : "LUA", tone };
	}
</script>

<div class="rig-console flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="workshop-console">
	<!-- Source Filter Pills + Clear -->
	<div class="flex min-h-[2rem] flex-none flex-wrap items-center justify-between gap-2 border-b border-surface-500/20 bg-surface-100 px-3 py-1 dark:bg-surface-800">
		<div class="flex flex-wrap items-center border border-surface-500/25 bg-surface-50 dark:bg-surface-900" role="group" aria-label="Console source filter">
			{#each CONSOLE_FILTERS as item (item.key)}
				{@const active = filter === item.key}
				{@const count = merged.counts[item.key] ?? 0}
				<button
					type="button"
					aria-pressed={active}
					data-testid="workshop-console-filter-{item.key}"
					class="console-bar-btn h-[1.375rem] px-2 text-3xs font-semibold uppercase tracking-wider whitespace-nowrap {active
						? 'bg-surface-200 text-primary-500 dark:bg-surface-700'
						: 'text-dim-60 hover:text-current'}"
					on:click={() => (filter = item.key)}
				>
					{item.label}{#if count > 0}<span class="ml-1 font-mono tabular-nums text-dim-60">{count}</span>{/if}
				</button>
			{/each}
		</div>
		<button
			type="button"
			class="console-bar-btn inline-flex h-6 flex-none items-center gap-1 px-2 text-2xs text-dim-70 hover:bg-surface-500/15 hover:text-current disabled:cursor-not-allowed disabled:text-dim-40"
			disabled={merged.entries.length === 0}
			title="Clear console output for this rig"
			data-testid="workshop-console-clear"
			on:click={clearConsole}
		>
			<Trash2 size={12} aria-hidden="true" />
			<span>Clear</span>
		</button>
	</div>

	<!-- Chronological Wrapped Feed -->
	<div
		bind:this={listEl}
		class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
		role="log"
		aria-live="polite"
		aria-label="Rig console output"
		data-testid="workshop-console-feed"
	>
		{#if merged.filtered.length}
			{#each merged.filtered as row (row.key)}
				{@const tag = badgeFor(row)}
				<div class="console-row border-b border-surface-500/15 px-3 py-1 font-mono text-2xs" data-console-category={row.category}>
					<span class="tabular-nums text-dim-50">{shortTime(row.time)}</span>
					<span class="font-semibold uppercase {tag.tone}">{tag.label}</span>
					<span class="console-text">
						{row.text}{#if row.category === "lua" && row.sourceLabel && row.sourceLabel !== "lua"}<span class="ml-1.5 text-3xs text-dim-50">· {row.sourceLabel}</span>{/if}
					</span>
				</div>
			{/each}
		{:else}
			<p class="p-4 text-xs text-dim-60" data-testid="workshop-console-empty">
				{#if filter === "all"}
					No console output
				{:else if filter === "lua"}
					No Lua logs
				{:else if filter === "event"}
					No <span class="font-mono">rig.event</span> emissions
				{:else}
					No interface logs
				{/if}
			</p>
		{/if}
	</div>
</div>

<style>
	.console-row {
		display: grid;
		grid-template-columns: auto 4.25rem minmax(0, 1fr);
		gap: 0.5rem;
		align-items: baseline;
		content-visibility: auto;
		contain-intrinsic-size: auto 1.5rem;
	}
	.console-text {
		min-width: 0;
		overflow-wrap: anywhere;
		word-break: break-word;
		white-space: pre-wrap;
	}
	:global(html.mobile) .console-bar-btn {
		min-height: 2.25rem;
		padding-left: 0.625rem;
		padding-right: 0.625rem;
	}
</style>
