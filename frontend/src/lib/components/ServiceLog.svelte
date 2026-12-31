<script context="module">
	const logTimeFormat = new Intl.DateTimeFormat("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hour12: false,
	});
	const logTimeCache = new Map();
	const time = (at) => {
		if (!at) return "";
		const cached = logTimeCache.get(at);
		if (cached !== undefined) return cached;
		const formatted = logTimeFormat.format(new Date(at));
		if (logTimeCache.size > 4096) logTimeCache.clear();
		logTimeCache.set(at, formatted);
		return formatted;
	};
</script>

<script>
	// The Service log, in the app drawer (AppDrawer, id SERVICE_LOG_DRAWER)
	// or, `embedded`, docked as a card on Home: the service's own messages,
	// newest first, joined live by log.added (serviceLogStore). The level
	// filter, opening a line's pair and where it shows are in serviceLog.js.
	import { onMount } from "svelte";
	import { getDrawerStore, getToastStore } from "@skeletonlabs/skeleton";
	import { projectData } from "../../stores/projectData.js";
	import { goToRoute } from "../navigation.js";
	import { ArrowUpRight, X } from "lucide-svelte";
	import { extensionNames } from "../../stores/extensionNamesStore.js";
	import { serviceLogStore } from "../../stores/serviceLogStore.js";
	import { ledgerStore } from "../../stores/ledgerStore";
	import { mobile } from "../platform.js";
	import { LEVEL_FILTERS, canOpenPair, filterByLevel, openPair } from "../serviceLog.js";

	import { toastError, toastWarning } from "../toasts.js";
	/** Docked on Home: a card, inset like Home's other cards, with no drawer. */
	export let embedded = false;

	const drawerStore = getDrawerStore();
	const toastStore = getToastStore();

	onMount(() => {
		if (!embedded) {
			projectData.ensureLoaded("serviceLog").catch((err) => console.error("Loading Service log failed:", err));
		}
	});

	let level = "all";
	$: lines = filterByLevel($serviceLogStore.logs, level).toReversed();

	const levelTone = {
		ERROR: "text-error-600 dark:text-error-400",
		FATAL: "text-error-600 dark:text-error-400",
		WARN: "text-warning-700 dark:text-warning-400",
		WARNING: "text-warning-700 dark:text-warning-400",
	};
	$: source = (line) => (line.ExtensionID ? ($extensionNames.get(line.ExtensionID) ?? "") : "");

	async function open(line) {
		const opened = await openPair(line, {
			pairNumber: serviceLogStore.pairNumber,
			goto: (url) => {
				drawerStore.close();
				return goToRoute(url);
			},
			ledger: ledgerStore,
			onError: (message) => toastError(toastStore, message),
		});
		if (!opened) toastWarning(toastStore, "Pair not found");
	}

	const seg = "inline-flex h-6 flex-none items-center px-2 text-2xs font-semibold";
	$: inset = embedded ? "px-3" : "px-4";
</script>

<div
	class="flex h-full flex-col {embedded ? 'card text-surface-900-50-token' : ''}"
	data-testid={embedded ? "home-service-log-panel" : "service-log"}
>
	<div
		class="flex flex-none items-center gap-3 border-b border-surface-300-600-token {inset} py-2"
		class:service-log-head-mobile={$mobile}
	>
		<h3 class="text-sm font-bold">Service log</h3>
		<div
			class="inline-flex flex-none items-center divide-x divide-surface-300-600-token border border-surface-300-600-token bg-surface-50 dark:bg-surface-900"
			role="tablist"
			aria-label="Level"
			data-testid="service-log-level"
		>
			{#each LEVEL_FILTERS as filter}
				<button
					type="button"
					role="tab"
					aria-selected={level === filter.id}
					class="{seg} {level === filter.id ? 'bg-surface-200-700-token text-primary-700 dark:text-primary-300' : 'opacity-60'}"
					on:click={() => (level = filter.id)}>{filter.label}</button
				>
			{/each}
		</div>
		<span class="flex-1"></span>
		{#if $mobile}
			<button
				type="button"
				class="flex h-9 w-9 items-center justify-center opacity-70"
				aria-label="Close"
				on:click={() => drawerStore.close()}><X size={18} aria-hidden="true" /></button
			>
		{/if}
	</div>
	<div class="service-log-list min-h-0 flex-1 overflow-y-auto">
		{#each lines as line (line.ID)}
			{@const opens = canOpenPair(line)}
			<svelte:element
				this={opens ? "button" : "div"}
				type={opens ? "button" : undefined}
				class="service-log-row flex w-full items-baseline gap-3 border-b border-surface-300/60 {inset} py-1.5 text-left text-xs dark:border-surface-600/60 {opens
					? 'action-card'
					: ''}"
				title={opens ? "Open the pair" : undefined}
				data-testid="service-log-line"
				on:click={opens ? () => open(line) : undefined}
			>
				<span class="w-10 shrink-0 text-2xs font-semibold {levelTone[String(line.Level).toUpperCase()] ?? 'opacity-60'}"
					>{line.Level}</span
				>
				<span class="min-w-0 flex-1 break-words">
					{line.Message}
					{#if source(line)}<span class="ml-1 text-2xs opacity-60">· {source(line)}</span>{/if}
				</span>
				{#if opens}<span class="shrink-0 self-center opacity-60"><ArrowUpRight size={12} aria-hidden="true" /></span>{/if}
				<span class="shrink-0 font-mono text-2xs tabular-nums opacity-60">{time(line.Timestamp)}</span>
			</svelte:element>
		{:else}
			<p class="{inset} py-3 text-xs opacity-60">
				{$serviceLogStore.logs.length ? "No messages at this level" : "No messages yet"}
			</p>
		{/each}
	</div>
</div>

<style>
	.service-log-list {
		contain: layout style;
	}
	.service-log-row {
		content-visibility: auto;
		contain-intrinsic-size: auto 29px;
	}
	/* On a phone the drawer is a full-screen sheet with no backdrop to tap
	   (app.css), so the title row is as tall as a modal header and carries
	   a close button. */
	:global(html.mobile .service-log-head-mobile) {
		min-height: 3.5rem;
	}
</style>
