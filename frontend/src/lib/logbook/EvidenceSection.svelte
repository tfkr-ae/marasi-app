<script>
	// The record view's Evidence section: the evidence viewer, with the
	// Linked requests item in its tab row (Requests missing for a finding
	// with none, and Link, which opens a floating popover below the tab row
	// without shifting the evidence or collapsing full screen) and Expand,
	// which puts the whole section (tabs, list and pair) full screen over a
	// backdrop. Collapse, Esc or a click outside ends it; Esc closes the
	// Link popover before collapsing full screen, and collapses full screen
	// before the page takes it as Back. The pair has no Expand of its own
	// here. At phone width, full screen is a sheet below the safe area with
	// a grab handle, which a swipe down closes as the app's other sheets
	// close (swipeToClose.js, through closeTopOverlay).
	import { onDestroy } from "svelte";
	import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { AlertTriangle, Link2, Maximize2, Minimize2 } from "lucide-svelte";
	import { isDirty } from "../../stores/logbookStore.js";
	import { primaryVariant } from "../launchpad/format.js";
	import { openPageSheet } from "../overlayIsolation.js";
	import { mobile, phoneWidth } from "../platform.js";
	import EvidenceViewer from "./EvidenceViewer.svelte";
	import LinkRequestsPopover from "./LinkRequestsPopover.svelte";
	import { evidenceLayoutOf, fixOn, requestsMissing } from "./recordPlaces.js";

	export let store;
	/** "finding" or "testCase". */
	export let kind;
	export let record;
	/** The open field/chip inline fix, or null. */
	export let fix = null;
	/** The open Link requests popover fix, or null. */
	export let requestsFix = null;
	/** The record view's width, for the list's. */
	export let width = 1200;
	/** The evidence box's style in place (a phone's height). */
	export let boxStyle = "";
	export let onSaveRequests = () => {};

	const modalStore = getModalStore();
	$: primary = primaryVariant($modeCurrent);
	$: requests = record.Requests ?? [];
	$: missing = requestsMissing(kind, record);
	$: activeRequestsFix = fixOn(requestsFix, kind, record);
	$: linking = !!activeRequestsFix;

	let full = false;
	// The leave prompt sits in the record view, under the full screen.
	$: if (fix?.leaving || requestsFix?.leaving) full = false;
	$: sheet = full && $phoneWidth;
	$: shape = evidenceLayoutOf({ full, mobile: $mobile, width });

	// While full screen, closeTopOverlay (a swipe down, Android's Back)
	// collapses it.
	let releaseSheet = null;
	$: if (full && !releaseSheet) releaseSheet = openPageSheet(() => (full = false));
	$: if (!full && releaseSheet) {
		releaseSheet();
		releaseSheet = null;
	}
	onDestroy(() => releaseSheet?.());

	function onKeydown(event) {
		if (event.key !== "Escape" || $modalStore[0]) return;
		if (linking) {
			if (fix?.leaving || requestsFix?.leaving) return;
			const at = event.target?.closest ? event.target : null;
			if (at?.closest("input, textarea, select") && !at.closest(".logbook-evidence-fix")) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			store.closeRequestsFix();
			return;
		}
		if (!full) return;
		// A field keeps its Esc; the request, response and note editors
		// (CodeMirror) don't, so Esc collapses from inside them too. The
		// capture listener stops it before the page's Esc goes Back.
		const at = event.target?.closest ? event.target : null;
		if (at?.closest("input, textarea, select")) return;
		if (at?.closest("[contenteditable='true']") && !at.closest(".cm-editor")) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		full = false;
	}

	function link() {
		if (linking && !isDirty(activeRequestsFix)) {
			store.cancelRequestsFix();
			return;
		}
		store.startFix("Requests");
	}

	let viewer;
	/** Picks the linked request `delta` steps away. */
	export const stepRequest = (delta) => viewer?.stepRequest(delta);
	/** Toggles the picked request's note. */
	export const toggleNote = () => viewer?.toggleNote();
	/** Toggles the picked request's response render mode. */
	export const toggleRender = () => viewer?.toggleRender();
	/** Expands or collapses the evidence section. */
	export function toggleFullscreen() {
		full = !full;
	}
	/** Opens or focuses the Link requests popover. */
	export function linkRequests() {
		store.startFix("Requests");
	}
</script>

<svelte:window on:keydown|capture={onKeydown} />

<div class="flex min-h-0 flex-1 flex-col" data-item="Requests">
	<!-- Full screen, this is a backdrop over the page with the box inside
	     it; a press on the backdrop collapses. On a phone the box is the
	     sheet, with its handle, and the backdrop fades as it is swiped. -->
	<div class="flex min-h-0 flex-1 flex-col {full ? 'logbook-evidence-expanded fixed inset-0 z-[1000] p-3' : ''}">
		{#if full}
			<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
			<div
				class="logbook-evidence-backdrop absolute inset-0 bg-surface-backdrop-token"
				data-sheet-backdrop
				on:mousedown={() => (full = false)}
			></div>
		{/if}
		<div
			class="logbook-record-evidence relative flex flex-1 flex-col ring-1 ring-surface-500/30 {full
				? 'min-h-0 bg-surface-50 shadow-2xl dark:bg-surface-900'
				: 'min-h-[27.5rem]'} {sheet ? 'logbook-evidence-sheet' : ''}"
			style={full ? "" : boxStyle}
			role={full ? "dialog" : undefined}
			aria-label={full ? "Evidence" : undefined}
		>
			{#if sheet}
				<div class="logbook-evidence-handle flex h-5 flex-none items-center justify-center" aria-hidden="true">
					<span class="h-1 w-10 bg-surface-500/50"></span>
				</div>
			{/if}
			<div class="flex min-h-0 flex-1 flex-col">
			{#key `${kind}:${record.ID}`}
				<EvidenceViewer
					bind:this={viewer}
					{store}
					{kind}
					recordId={record.ID}
					{requests}
					artifacts={record.Artifacts ?? []}
					listWidth={shape.listWidth}
					layout={shape.layout}
					expandPair={false}
					on:messages={() => (full = false)}
				>
					<svelte:fragment slot="tabs">
						<span class="flex-1"></span>
						{#if missing}
							<span class="logbook-requests-missing flex flex-none items-center gap-1 whitespace-nowrap px-1 text-2xs font-semibold text-warning-800 dark:text-warning-400"
								><AlertTriangle size={11} class="flex-none" />Requests missing</span
							>
						{/if}
						<button
							type="button"
							class="logbook-evidence-link btn btn-sm gap-1 px-2.5 py-0.5 text-2xs {primary}"
							title="Link requests"
							aria-label="Link requests"
							aria-haspopup="dialog"
							aria-expanded={linking}
							data-fix-open="Requests"
							on:click={link}><Link2 size={12} />{#if !$phoneWidth}Link{/if}</button
						>
						<button
							type="button"
							class="logbook-evidence-expand btn btn-sm gap-1 px-2.5 py-0.5 text-2xs {primary}"
							title={full ? "Collapse (Esc)" : "Expand"}
							aria-label={full ? "Collapse evidence" : "Expand evidence"}
							aria-pressed={full}
							on:click={() => (full = !full)}
							>{#if full}<Minimize2 size={12} />{:else}<Maximize2 size={12} />{/if}{#if !$phoneWidth}{full ? "Collapse" : "Expand"}{/if}</button
						>
					</svelte:fragment>
					<svelte:fragment slot="overlay" let:readRow>
						{#if activeRequestsFix}
							<LinkRequestsPopover {store} fix={activeRequestsFix} {readRow} on:save={onSaveRequests} />
						{/if}
					</svelte:fragment>
				</EvidenceViewer>
			{/key}
			</div>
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
