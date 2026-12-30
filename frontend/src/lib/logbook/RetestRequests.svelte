<script>
	// A retest's own linked request/response pairs: compact header row with
	// count, floating Link popover, and full-screen / phone-sheet Expand
	// matching EvidenceSection.svelte (reusing .logbook-evidence-expanded,
	// .logbook-evidence-sheet, and overlayIsolation's pageSheet so swipe-down,
	// backdrop fade, safe-area padding, and Esc isolation work identically).
	import { tick } from "svelte";
	import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Link2, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen } from "lucide-svelte";
	import { NO_BODIES } from "../../stores/trafficApi.js";
	import { primaryVariant } from "../launchpad/format.js";
	import { pageSheet } from "../overlayIsolation.js";
	import { mobile, phoneWidth } from "../platform.js";
	import { createPairRows } from "./pairRows.js";
	import { evidenceLayoutOf } from "./recordPlaces.js";
	import RequestList from "./RequestList.svelte";
	import RequestPair from "./RequestPair.svelte";
	import RequestStepper from "./RequestStepper.svelte";
	import { RETEST_BADGE } from "./retestColors.js";
	import RetestLinkPopover from "./RetestLinkPopover.svelte";

	export let store;
	export let findingId;
	export let retest;
	/** 1-based chronological retest number. */
	export let index = 1;
	/** Available width of the record view, for list width and mobile stacking. */
	export let width = 1200;

	const modalStore = getModalStore();

	$: primary = primaryVariant($modeCurrent);
	$: requests = retest?.Requests ?? [];

	let linking = false;
	let linkPopover;
	let linkBtnEl;
	let expandBtnEl;
	let full = false;
	let folded = true;
	let listOpen = false;

	$: sheet = full && $phoneWidth;
	$: shape = evidenceLayoutOf({ full, mobile: $mobile, width });
	$: narrow = folded && shape.layout !== "stack";
	$: if (!requests.length) listOpen = false;

	let selected = retest?.Requests?.[0] ?? null;
	$: if (!requests.some((id) => String(id) === String(selected))) selected = requests[0] ?? null;

	function openFull() {
		if (full) return;
		full = true;
		tick().then(() => expandBtnEl?.focus());
	}

	function closeFull() {
		if (!full) return;
		full = false;
		tick().then(() => {
			if (expandBtnEl?.isConnected) expandBtnEl.focus();
			else linkBtnEl?.focus();
		});
	}

	function toggleLink() {
		if (linking) linkPopover?.requestClose();
		else linking = true;
	}

	const pairs = new Map();
	const read = (id) => {
		const key = String(id);
		if (!pairs.has(key)) {
			const pending = store.readPair(id).catch((err) => {
				console.error("Reading the retest request failed:", err);
				if (pairs.get(key) === pending) pairs.delete(key);
				throw err;
			});
			pairs.set(key, pending);
		}
		return pairs.get(key);
	};
	const readRow = createPairRows({
		listLinked: () => [],
		readPair: (id) => store.readPair(id, NO_BODIES),
	});

	function onKeydown(event) {
		if (event.key !== "Escape" || $modalStore[0]) return;
		if (linking) {
			const at = event.target?.closest ? event.target : null;
			if (at?.closest("input, textarea, select") && !at.closest(".logbook-retest-link-popover")) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			linkPopover?.requestClose();
			return;
		}
		if (!full) return;
		const at = event.target?.closest ? event.target : null;
		if (at?.closest("input, textarea, select")) return;
		if (at?.closest("[contenteditable='true']") && !at.closest(".cm-editor")) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		closeFull();
	}
</script>

<svelte:window on:keydown|capture={onKeydown} />

<div
	class="logbook-retest-requests flex flex-col {full ? 'logbook-evidence-expanded fixed inset-0 z-[1000] p-3' : ''}"
	data-retest-requests={retest.ID}
	data-retest-expanded={full ? retest.ID : undefined}
>
	{#if full}
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<div
			class="logbook-evidence-backdrop absolute inset-0 bg-surface-backdrop-token"
			data-sheet-backdrop
			use:pageSheet={closeFull}
			on:mousedown={closeFull}
		></div>
	{/if}

	<div
		class="relative flex flex-col {full
			? 'min-h-0 flex-1 overscroll-contain bg-surface-50 shadow-2xl ring-1 ring-surface-500/30 dark:bg-surface-900'
			: ''} {sheet ? 'logbook-evidence-sheet' : ''}"
		role={full ? "dialog" : undefined}
		aria-modal={full ? "true" : undefined}
		aria-label={full ? `Retest #${index} requests` : undefined}
	>
		{#if sheet}
			<div class="logbook-evidence-handle flex h-5 flex-none items-center justify-center" aria-hidden="true">
				<span class="h-1 w-10 bg-surface-500/50"></span>
			</div>
		{/if}

		<div class="flex h-8 flex-none items-center gap-1.5 bg-surface-100/50 px-2.5 text-xs dark:bg-surface-800/40 {requests.length || full ? 'border-b border-surface-500/25' : ''}">
			{#if full}
				<span class="font-mono text-2xs font-bold tabular-nums text-dim-60">#{index}</span>
				<span class="badge px-1.5 py-0.5 text-3xs font-semibold {RETEST_BADGE[retest.Status] ?? 'variant-soft'}">{retest.Status}</span>
			{/if}
			<span class="text-2xs font-semibold text-dim-80">Requests</span>
			<span class="text-3xs tabular-nums text-dim-60" data-retest-request-count>{requests.length}</span>
			<span class="flex-1"></span>
			<button
				bind:this={linkBtnEl}
				type="button"
				class="logbook-retest-link btn btn-sm gap-1 px-2 py-0.5 text-2xs {primary}"
				title="Link requests"
				aria-label="Link requests"
				aria-haspopup="dialog"
				aria-expanded={linking}
				data-retest-link={retest.ID}
				on:click={toggleLink}><Link2 size={12} aria-hidden="true" />{#if !$phoneWidth}Link{/if}</button
			>
			{#if requests.length || full}
				<button
					bind:this={expandBtnEl}
					type="button"
					class="logbook-retest-expand btn btn-sm gap-1 px-2 py-0.5 text-2xs {primary}"
					title={full ? "Collapse (Esc)" : "Expand"}
					aria-label={full ? "Collapse retest requests" : "Expand retest requests"}
					aria-pressed={full}
					data-retest-expand={retest.ID}
					on:click={() => (full ? closeFull() : openFull())}
					>{#if full}<Minimize2 size={12} aria-hidden="true" />{:else}<Maximize2 size={12} aria-hidden="true" />{/if}{#if !$phoneWidth}{full ? "Collapse" : "Expand"}{/if}</button
				>
			{/if}
		</div>

		<div class="relative flex flex-col {full ? 'min-h-0 flex-1' : ''}">
			{#if linking}
				<RetestLinkPopover bind:this={linkPopover} {store} {findingId} {retest} {readRow} onClose={() => (linking = false)} />
			{/if}

			{#if requests.length}
				<div class="flex flex-col {full ? 'min-h-0 flex-1' : $phoneWidth ? 'h-[24rem]' : 'h-[22rem]'}">
					{#if $phoneWidth}
						<RequestStepper ids={requests} read={readRow} bind:selected bind:open={listOpen} />
						<div class="relative min-h-0 flex-1">
							{#if selected != null}<RequestPair id={selected} {read} expandable={false} on:messages={closeFull} />{/if}
							{#if listOpen}
								<div class="logbook-stepper-list absolute inset-0 z-10 flex flex-col bg-surface-50 dark:bg-surface-900">
									<RequestList ids={requests} read={readRow} bind:selected roomy on:pick={() => (listOpen = false)} />
								</div>
							{/if}
						</div>
					{:else}
						<div class="flex min-h-0 flex-1 {shape.layout === 'stack' ? 'flex-col' : ''}">
							<div
								class="logbook-evidence-list flex min-h-0 flex-none flex-col {narrow ? 'px-0.5 py-1' : 'p-1.5'} {shape.layout === 'stack'
									? 'max-h-[40%] border-b'
									: 'border-r'} border-surface-500/30"
								class:folded={narrow}
								style={shape.layout === "stack" ? "" : `width: ${narrow ? 52 : shape.listWidth}px`}
							>
								{#if shape.layout !== "stack"}
									<button
										type="button"
										class="btn btn-sm mb-1 h-6 flex-none gap-1 px-1.5 py-0 text-3xs {primary} {narrow ? 'justify-center' : 'self-start'}"
										title={narrow ? "Widen the list" : "Fold the list"}
										aria-label={narrow ? "Widen the list" : "Fold the list"}
										aria-expanded={!narrow}
										on:click={() => (folded = !folded)}
										>{#if narrow}<PanelLeftOpen size={14} aria-hidden="true" />{:else}<PanelLeftClose size={14} aria-hidden="true" /><span class="uppercase tracking-wider">Fold</span>{/if}</button
									>
								{/if}
								<RequestList ids={requests} read={readRow} bind:selected compact={narrow} />
							</div>
							<div class="min-h-0 min-w-0 flex-1">
								{#if selected != null}
									<RequestPair id={selected} {read} expandable={false} on:messages={closeFull} />
								{/if}
							</div>
						</div>
					{/if}
				</div>
			{:else if full}
				<p class="p-8 text-center text-2xs text-dim-60">No requests linked</p>
			{/if}
		</div>
	</div>
</div>

<style>
	/* Mobile: full screen inside the safe area, as the app's sheets are. */
	:global(html.mobile .logbook-evidence-expanded) {
		padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
	}
	/* The phone's sheet: from under the status bar to the screen's foot,
	   its own surface past the home indicator, sliding up as it opens. */
	:global(html.mobile .logbook-evidence-expanded:has(> .logbook-evidence-sheet)) {
		padding: var(--safe-top) 0 0 0;
	}
	:global(html.mobile .logbook-evidence-sheet) {
		overflow: hidden;
		padding: 0 var(--safe-right, 0px) var(--safe-bottom, 0px) var(--safe-left, 0px);
		box-shadow: none;
		--tw-ring-shadow: 0 0 #0000;
		animation: logbook-sheet-up 240ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	@keyframes -global-logbook-sheet-up {
		from {
			transform: translate3d(0, 100%, 0);
		}
	}
</style>
