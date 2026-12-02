<script>
	// The record view's Evidence section: the evidence viewer, with the
	// Linked requests item in its tab row (Requests missing for a finding
	// with none, and Link, which opens that inline fix above the evidence)
	// and Expand, which puts the whole section (tabs, list and pair) full
	// screen over a backdrop. Collapse, Esc or a click outside ends it; Esc
	// collapses before the page takes it as Back. The pair has no Expand of
	// its own here.
	import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { AlertTriangle, Link2, Maximize2, Minimize2 } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { mobile, phoneWidth } from "../platform.js";
	import EvidenceViewer from "./EvidenceViewer.svelte";
	import InlineFix from "./InlineFix.svelte";
	import { requestsMissing } from "./recordPlaces.js";

	export let store;
	/** "finding" or "testCase". */
	export let kind;
	export let record;
	/** The open inline fix, or null. */
	export let fix = null;
	export let testCases = [];
	/** The record view's width, for the list's. */
	export let width = 1200;
	/** The evidence box's style in place (a phone's height). */
	export let boxStyle = "";
	export let onSave = () => {};
	export let onLeave = () => {};

	const modalStore = getModalStore();
	$: primary = primaryVariant($modeCurrent);
	$: requests = record.Requests ?? [];
	$: missing = requestsMissing(kind, record);
	$: linking = fix?.item === "Requests" && fix.kind === kind && String(fix.id) === String(record.ID);

	let full = false;
	// The leave prompt sits in the record view, under the full screen.
	$: if (fix?.leaving) full = false;

	function onKeydown(event) {
		if (!full || event.key !== "Escape" || $modalStore[0]) return;
		if (event.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		full = false;
	}

	function link() {
		full = false;
		store.startFix("Requests");
	}

	let viewer;
	/** Picks the linked request `delta` steps away. */
	export const stepRequest = (delta) => viewer?.stepRequest(delta);
	/** Toggles the picked request's note. */
	export const toggleNote = () => viewer?.toggleNote();
</script>

<svelte:window on:keydown|capture={onKeydown} />

<div class="flex min-h-0 flex-1 flex-col" data-item="Requests">
	{#if linking}
		<div class="logbook-evidence-fix mb-2">
			<InlineFix {store} {fix} {testCases} on:save={onSave} on:leave={onLeave} />
		</div>
	{/if}
	<!-- Full screen, this is a backdrop over the page with the box inside
	     it; a press on the backdrop itself collapses. -->
	<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
	<div
		class="flex min-h-0 flex-1 flex-col {full ? 'logbook-evidence-expanded fixed inset-0 z-[1000] bg-surface-backdrop-token p-3' : ''}"
		on:mousedown|self={() => (full = false)}
	>
		<div
			class="logbook-record-evidence flex-1 ring-1 ring-surface-500/30 {full
				? 'min-h-0 bg-surface-50 shadow-2xl dark:bg-surface-900'
				: 'min-h-[27.5rem]'}"
			style={full ? "" : boxStyle}
			role={full ? "dialog" : undefined}
			aria-label={full ? "Evidence" : undefined}
		>
			{#key `${kind}:${record.ID}`}
				<EvidenceViewer
					bind:this={viewer}
					{store}
					{kind}
					recordId={record.ID}
					{requests}
					artifacts={record.Artifacts ?? []}
					listWidth={full ? 340 : width > 1000 ? 300 : 240}
					layout={$mobile && !full && width < 560 ? "stack" : "split"}
					expandPair={false}
					on:messages={() => (full = false)}
				>
					<svelte:fragment slot="tabs">
						<span class="flex-1"></span>
						{#if missing}
							<span class="logbook-requests-missing flex items-center gap-1 px-1 text-2xs font-semibold text-warning-800 dark:text-warning-400"
								><AlertTriangle size={11} />{$phoneWidth ? "Missing" : "Requests missing"}</span
							>
						{/if}
						{#if !linking}
							<button
								type="button"
								class="logbook-evidence-link flex items-center gap-1 text-2xs {missing
									? `btn btn-sm px-2.5 py-0.5 ${primary}`
									: 'px-2 opacity-70 hover:opacity-100'}"
								title="Link requests"
								data-fix-open="Requests"
								on:click={link}><Link2 size={12} />Link</button
							>
						{/if}
						<button
							type="button"
							class="logbook-evidence-expand flex items-center gap-1 px-2 text-2xs opacity-70 hover:opacity-100"
							title={full ? "Collapse (Esc)" : "Expand"}
							aria-label={full ? "Collapse evidence" : "Expand evidence"}
							aria-pressed={full}
							on:click={() => (full = !full)}
							>{#if full}<Minimize2 size={12} />{:else}<Maximize2 size={12} />{/if}{#if !$phoneWidth}{full ? "Collapse" : "Expand"}{/if}</button
						>
					</svelte:fragment>
				</EvidenceViewer>
			{/key}
		</div>
	</div>
</div>

<style>
	/* Mobile: full screen inside the safe area, as the app's sheets are. */
	:global(html.mobile .logbook-evidence-expanded) {
		padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
	}
</style>
