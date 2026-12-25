<script>
	// Thin 50/50 pane identifier bar directly above the side-by-side Ledger
	// drawer editors: Request + byte length + Prettify, Wrap lines, Find and Copy icons on the left;
	// Response | Note | Metadata switcher + response length / note save state
	// + the same icons on the right. Find
	// dispatches `find` with "request" or "right" for the drawer to open the
	// editor's find panel.
	import { createEventDispatcher } from "svelte";
	import { Copy, Search } from "lucide-svelte";
	import { menuDispatcher } from "../keybindings/app.js";
	import ResponseModeToggle from "../render/ResponseModeToggle.svelte";
	import PaneToggles from "../components/PaneToggles.svelte";
	import IndexCutMark from "./IndexCutMark.svelte";
	import { indexCutLabel } from "./table.js";
	import { DRAWER_CONTEXT, paneHeaderState, shortcutTooltip } from "./drawerPresentation.js";

	/** "note" or "metadata" while one shows in place of the response; null for Response. */
	export let pane = null;
	export let responseMode = "raw";
	export let requestBody = "";
	export let responseBody = "";
	export let metadataBody = null;
	export let hasResponse = false;
	export let hasNote = false;
	export let noteLoaded = true;
	export let noteStatus = "saved";
	/** The pair's IndexCut: which bodies search reads only in part. */
	export let indexCut = null;
	/** By side, whether Prettify can't change its text (`chunked` in shownText.js). */
	export let chunkedIn = {};
	/** By side, the colour of a match Prettify hides, and whether a long line paused wrapping. */
	export let prettifyHidesIn = {};
	export let wrapPausedIn = {};
	/** Whether each side shows an editor that find can open in. */
	export let requestFindable = false;
	export let rightFindable = false;

	const dispatch = createEventDispatcher();

	$: keymap = $menuDispatcher;
	$: header = paneHeaderState({
		pane,
		requestBody,
		responseBody,
		metadataBody,
		hasResponse,
		hasNote,
		noteLoaded,
		noteStatus,
	});

	$: requestCut = indexCutLabel(indexCut, "request");
	$: responseCut = indexCutLabel(indexCut, "response");

	function copyRight() {
		const copy = header.right.copy;
		if (!copy || copy.disabled) return;
		if (copy.kind === "metadata") dispatch("copymetadata");
		else if (copy.kind === "note") dispatch("copynote");
		else if (copy.actionId) dispatch("action", copy.actionId);
	}

	const iconBtn =
		"inline-flex h-full w-7 flex-none items-center justify-center opacity-60 hover:bg-primary-500/10 hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent";
</script>

<!-- Fills are a primary tint, which the grey border lines stay visible against.
     leading-none keeps the labels inside the 23px between the borders: at the
     inherited 24px line height the columns grew over the bottom border. -->
<div
	class="ledger-drawer-pane-bar grid h-6 flex-none grid-cols-2 border-b leading-none border-surface-300-600-token bg-surface-50 dark:bg-surface-900"
>
	<div class="flex min-w-0 items-stretch justify-between gap-2 pl-2.5" data-pane-side="request">
		<div class="flex min-w-0 items-center gap-1.5">
			<span class="h-1.5 w-1.5 flex-none rounded-full bg-primary-500" aria-hidden="true"></span>
			<span class="text-3xs font-semibold uppercase tracking-wider opacity-80">{header.left.label}</span>
			{#if header.left.sizeText}
				<span class="font-mono text-3xs tabular-nums opacity-45">{header.left.sizeText}</span>
			{/if}
			<IndexCutMark label={requestCut} />
		</div>
		<div class="ledger-drawer-pane-tools flex flex-none items-stretch">
			<PaneToggles
				side="request"
				context={DRAWER_CONTEXT}
				prettifiable={!chunkedIn.request}
				prettifyHides={prettifyHidesIn.request}
				wrapPaused={wrapPausedIn.request}
			/>
			<button
				type="button"
				class={iconBtn}
				disabled={!requestFindable}
				title="Find in request"
				aria-label="Find in request"
				data-testid="drawer-find-request"
				on:click={() => dispatch("find", "request")}
			>
				<Search size={12} />
			</button>
			<button
				type="button"
				class={iconBtn}
				title={shortcutTooltip(header.left.copy.label, header.left.copy.actionId, keymap)}
				aria-label={header.left.copy.label}
				on:click={() => dispatch("action", header.left.copy.actionId)}
			>
				<Copy size={12} />
			</button>
		</div>
	</div>

	<div
		class="ledger-drawer-pane-right flex min-w-0 items-stretch justify-between gap-2 border-l border-surface-300-600-token"
		data-pane-side={pane === null ? "response" : null}
	>
		<div class="ledger-drawer-pane-tabs flex min-w-0 items-stretch" role="tablist" aria-label="Right pane">
			{#each header.right.tabs as tab (tab.label)}
				<button
					type="button"
					role="tab"
					aria-selected={header.right.activePane === tab.id}
					data-status={tab.id === "note" ? noteStatus : null}
					class="inline-flex h-full flex-none items-center gap-1 px-2.5 text-3xs font-semibold uppercase tracking-wider {header
						.right.activePane === tab.id
						? 'bg-primary-500/20 text-primary-500'
						: 'opacity-50 hover:bg-primary-500/10 hover:opacity-90'}"
					title={tab.actionId ? shortcutTooltip(tab.title, tab.actionId, keymap) : tab.title}
					on:click={() => dispatch("pane", tab.id)}
				>
					<span>{tab.label}</span>
					{#if tab.dot}
						<span class="h-1.5 w-1.5 flex-none rounded-full {tab.dot}" aria-hidden="true"></span>
					{/if}
				</button>
			{/each}
		</div>

		<div class="ledger-drawer-pane-tools flex flex-none items-stretch gap-1.5">
			{#if pane === null && responseCut}
				<span class="flex items-center"><IndexCutMark label={responseCut} /></span>
			{/if}
			{#if pane === null && hasResponse}
				<ResponseModeToggle bind:mode={responseMode} actionId="ledger.drawer-open.toggle-render" flush />
			{/if}
			{#if header.right.metaText}
				{#if pane === "note"}
					<span class="self-center text-3xs {header.right.metaTone}" role="status">{header.right.metaText}</span>
				{:else}
					<span class="ledger-drawer-pane-size self-center font-mono text-3xs tabular-nums {header.right.metaTone}"
						>{header.right.metaText}</span
					>
				{/if}
			{/if}
			{#if pane === null}
				<PaneToggles
					side="response"
					context={DRAWER_CONTEXT}
					prettifiable={!chunkedIn.response}
					prettifyHides={prettifyHidesIn.response}
					wrapPaused={wrapPausedIn.response}
					disabled={responseMode === "render"}
				/>
			{/if}
			<button
				type="button"
				class={iconBtn}
				disabled={!rightFindable}
				title="Find in {header.right.findLabel}"
				aria-label="Find in {header.right.findLabel}"
				data-testid="drawer-find-right"
				on:click={() => dispatch("find", "right")}
			>
				<Search size={12} />
			</button>
			{#if header.right.copy}
				<button
					type="button"
					class={iconBtn}
					disabled={header.right.copy.disabled}
					title={header.right.copy.disabled && header.right.copy.disabledHint
						? header.right.copy.disabledHint
						: shortcutTooltip(header.right.copy.label, header.right.copy.actionId, keymap)}
					aria-label={header.right.copy.label}
					on:click={copyRight}
				>
					<Copy size={12} />
				</button>
			{/if}
		</div>
	</div>
</div>

<style>
	/* A narrow right half (a phone's split drawer, an iPhone Duo unfolded)
	   can't fit the three tabs beside Raw | Render, the size and the tools.
	   The tools keep their width; the tabs scroll sideways under them rather
	   than drawing over them, and the response's size goes first, under
	   29.5rem, about what the tabs and tools take side by side. */
	.ledger-drawer-pane-right {
		container-type: inline-size;
	}
	.ledger-drawer-pane-tabs {
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
	}
	.ledger-drawer-pane-tabs::-webkit-scrollbar {
		display: none;
	}
	@container (max-width: 29.5rem) {
		.ledger-drawer-pane-size {
			display: none;
		}
	}
</style>
