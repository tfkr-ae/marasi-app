<script>
	// A record's evidence: Requests and Artifacts tabs, each a list beside
	// (or above) a viewer: the request and response pair, or the artifact's
	// preview. The lists and viewers are their own components, so an editor
	// can put its own lists beside the same viewers. Beside the viewer the
	// list starts folded to a narrow column (numbers and statuses, or
	// icons) each time the viewer mounts; a toggle widens it.
	import ArtifactList from "./ArtifactList.svelte";
	import ArtifactPreview from "./ArtifactPreview.svelte";
	import RequestList from "./RequestList.svelte";
	import RequestPair from "./RequestPair.svelte";
	import RequestStepper from "./RequestStepper.svelte";
	import { tick } from "svelte";
	import { PanelLeftClose, PanelLeftOpen } from "lucide-svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { createPairRows } from "./pairRows.js";
	import { NO_BODIES } from "../../stores/trafficApi.js";
	import { stepRequest as stepFrom } from "./requestStep.js";

	/** readPair, listLinkedRows, readArtifact and downloadArtifact, as the Logbook store has them. */
	export let store;
	/** The record's kind ("finding" or "testCase") and ID, whose saved links the list reads in one query. */
	export let kind = null;
	export let recordId = null;
	/** Linked request IDs. */
	export let requests = [];
	/** ArtifactMetadata list. */
	export let artifacts = [];
	/** "split": the list beside the viewer; "stack": the list above it. */
	export let layout = "split";
	export let listWidth = 280;
	/** The request above the response inside the viewer. */
	export let stackPair = false;
	/** The pair offers its own Expand; off where the container expands the whole section. */
	export let expandPair = true;
	export let tab = "requests";

	$: primary = primaryVariant($modeCurrent);

	// Not remembered: a record opens with the list folded.
	let folded = true;
	$: narrow = folded && layout !== "stack";

	// On a phone the requests are a stepper above the pair; tapping it opens
	// the full list over the pair.
	let listOpen = false;
	$: if (tab !== "requests") listOpen = false;

	// The viewer reads the picked pair in full, once; the list reads only
	// rows (pairRows.js), so a record with many links never reads every
	// body. Transient read errors are evicted so selecting the request again
	// or clicking Retry can recover.
	const pairs = new Map();
	const read = (id) => {
		const key = String(id);
		if (!pairs.has(key)) {
			const pending = store.readPair(id).catch((err) => {
				if (pairs.get(key) === pending) pairs.delete(key);
				throw err;
			});
			pairs.set(key, pending);
		}
		return pairs.get(key);
	};
	const readRow = createPairRows({
		listLinked: () => (kind && recordId != null ? store.listLinkedRows(kind, recordId, requests.length) : []),
		readPair: (id) => store.readPair(id, NO_BODIES),
	});

	let request = requests[0] ?? null;
	let artifactID = artifacts[0]?.ID ?? null;
	$: if (!requests.some((id) => String(id) === String(request))) request = requests[0] ?? null;
	$: if (!artifacts.some((a) => String(a.ID) === String(artifactID))) artifactID = artifacts[0]?.ID ?? null;
	$: artifact = artifacts.find((a) => String(a.ID) === String(artifactID)) ?? null;

	// The page's keys (logbook.next-request, previous-request and
	// toggle-note) reach the requests through these; each shows the
	// Requests tab first.
	let pair;
	let shownTab = false;
	function showRequests() {
		if (!requests.length) return false;
		shownTab = tab !== "requests";
		tab = "requests";
		listOpen = false;
		return true;
	}
	/** Picks the request `delta` steps away; stops at either end. */
	export function stepRequest(delta) {
		if (!showRequests() || shownTab) return;
		request = stepFrom(requests, request, delta);
	}
	/** Shows the picked request's note in the response's place, or the response again. */
	export async function toggleNote() {
		if (!showRequests()) return;
		await tick();
		pair?.toggleNote();
	}
	/** Toggles the picked request's response between raw HTTP and rendered preview. */
	export async function toggleRender() {
		if (!showRequests()) return;
		await tick();
		pair?.toggleRender();
	}
</script>

<div class="logbook-evidence flex h-full min-h-0 flex-col">
	<div class="flex h-9 flex-none items-center gap-1 border-b border-surface-500/30 px-2 text-xs" role="tablist">
		{#each [["requests", "Requests", requests.length], ["artifacts", "Artifacts", artifacts.length]] as [key, name, n]}
			<button
				type="button"
				role="tab"
				aria-selected={tab === key}
				class="relative flex h-full items-center gap-1 px-3 {tab === key ? 'font-bold' : 'opacity-70 hover:opacity-100'}"
				on:click={() => (tab = key)}
			>
				{name} <span class="text-3xs font-normal opacity-60">{n}</span>
				<!-- Overlays the row's bottom edge, so the label centres in the full row. -->
				{#if tab === key}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
			</button>
		{/each}
		<slot name="tabs" />
	</div>
	<div class="relative flex min-h-0 flex-1 flex-col">
		<slot name="overlay" {readRow} />
		{#if $phoneWidth && tab === "requests" && requests.length}
			<RequestStepper ids={requests} read={readRow} bind:selected={request} bind:open={listOpen} />
			<div class="relative min-h-0 flex-1">
				{#if request != null}<RequestPair bind:this={pair} id={request} {read} expandable={expandPair} on:messages />{/if}
				{#if listOpen}
					<div class="logbook-stepper-list absolute inset-0 z-10 flex flex-col bg-surface-50 dark:bg-surface-900">
						<RequestList ids={requests} read={readRow} bind:selected={request} roomy on:pick={() => (listOpen = false)} />
					</div>
				{/if}
			</div>
		{:else}
			<div class="flex min-h-0 flex-1 {layout === 'stack' ? 'flex-col' : ''}">
				<div
					class="logbook-evidence-list flex min-h-0 flex-none flex-col {narrow ? 'px-0.5 py-1' : 'p-1.5'} {layout === 'stack'
						? 'max-h-[40%] border-b'
						: 'border-r'} border-surface-500/30"
					class:folded={narrow}
					style={layout === "stack" ? "" : `width: ${narrow ? 52 : listWidth}px`}
				>
					{#if layout !== "stack"}
						<button
							type="button"
							class="logbook-evidence-fold btn btn-sm mb-1 h-6 flex-none gap-1 px-1.5 py-0 text-3xs {primary} {narrow
								? 'justify-center'
								: 'self-start'}"
							title={narrow ? "Widen the list" : "Fold the list"}
							aria-label={narrow ? "Widen the list" : "Fold the list"}
							aria-expanded={!narrow}
							on:click={() => (folded = !folded)}
							>{#if narrow}<PanelLeftOpen size={14} />{:else}<PanelLeftClose size={14} /><span class="uppercase tracking-wider">Fold</span>{/if}</button
						>
					{/if}
					{#if tab === "requests"}
						<RequestList ids={requests} read={readRow} bind:selected={request} compact={narrow} />
					{:else}
						<ArtifactList {artifacts} bind:selected={artifactID} compact={narrow} />
					{/if}
				</div>
				<div class="min-h-0 min-w-0 flex-1">
					{#if tab === "requests"}
						{#if request != null}
							<RequestPair bind:this={pair} id={request} {read} stack={stackPair} expandable={expandPair} on:messages />
						{:else}
							<p class="p-8 text-center text-2xs opacity-60">No requests</p>
						{/if}
					{:else}
						<ArtifactPreview {artifact} {store} />
					{/if}
				</div>
			</div>
		{/if}
	</div>
</div>
