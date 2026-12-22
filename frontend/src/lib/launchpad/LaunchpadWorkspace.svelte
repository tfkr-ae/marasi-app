<script>
	// The Launchpad workspace: top bar, then the Launchpad draft and the
	// selected entry's response side by side at full width. It reads the
	// store and calls its methods; confirmations belong to the page.
	import { onDestroy } from "svelte";
	import SendToChefButton from "../tools/cyberchef/SendToChefButton.svelte";
	import { httpHighlighting } from "../httpHighlight.js";
	import { editorTheme } from "../editorTheme.js";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";
	import { findMemory } from "../editorFindMemory.js";
	import { editorVim } from "../editorVimApp.js";
	import { modeCurrent, ProgressRadial, SlideToggle } from "@skeletonlabs/skeleton";
	import { Check, GitCompare, Globe, Pencil, RotateCcw, Send, Trash2, X } from "lucide-svelte";
	import { marasiConfig, paneWrap, prettify } from "../../stores";
	import { hiddenHeadersState } from "../../stores/hiddenHeadersStore.js";
	import { focusedSide } from "../focusedSide.js";
	import PaneToggles from "../components/PaneToggles.svelte";
	import EditableText from "../prettify/EditableText.svelte";
	import ShownText from "../prettify/ShownText.svelte";
	import { createShownText } from "../prettify/shownText.js";
	import { hiddenHeaders } from "../hiddenHeaders.js";
	import { longStrings } from "../longStrings.js";
	import { isDraftDirty, launchOf, pendingLaunchOf } from "../../stores/launchpadStore";
	import { joinedResponseStore } from "../../stores/joinedResponseStore.js";
	import { DELETE_LAUNCHPAD_PENDING_HINT } from "../launchPending.js";
	import { browserViewRefusal } from "../browserView.js";
	import { compareView } from "./compare.js";
	import { launchEndText, neutralVariant, primaryVariant, statusClass } from "./format.js";
	import { launchpadResponseView } from "./responseView.js";
	import LaunchpadCompare from "./LaunchpadCompare.svelte";
	import PaneTabs from "../components/PaneTabs.svelte";
	import ResponseModeToggle from "../render/ResponseModeToggle.svelte";
	import ResponseRenderPane from "../render/ResponseRenderPane.svelte";
	import PairNote from "../components/PairNote.svelte";
	import ResponseNoteSwitch from "../components/ResponseNoteSwitch.svelte";
	import { phoneWidth } from "../platform.js";
	import { swipePanes } from "../paneSwipe.js";

	export let store;
	export let responseMode = "raw";
	export let onEditorFocus = () => {};
	export let onLaunch = () => {};
	export let onCancel = () => {};
	export let onDelete = () => {};
	export let onBrowserView = () => {};
	export let launchDisabled = false;
	/** The dock's swipe handoff: a right swipe on Request opens the dock. */
	export let pullDock = null;

	$: state = $store;
	$: launchpadId = state.selectedLaunchpadId;
	$: launchpad = state.launchpads.find((item) => item.ID === launchpadId);
	$: entries = state.entriesByLaunchpad[launchpadId] || [];
	$: draft = state.draftsByLaunchpad[launchpadId];
	$: selectedId = state.selectedEntryByLaunchpad[launchpadId];
	$: entryIndex = entries.findIndex((entry) => entry.ID === selectedId);
	$: selectedEntry = entries[entryIndex] ?? null;
	$: details = selectedId ? state.detailsById[selectedId] : null;
	$: browserViewOff = browserViewRefusal(selectedEntry);
	$: dirty = isDraftDirty(state, launchpadId);
	$: pending = !!pendingLaunchOf(state, launchpadId);
	// The pane on show when the screen is too narrow for both (PaneTabs, and
	// a swipe between them), and which of Response and Note shows beside the
	// request otherwise. A launch shows its response.
	const NARROW_PANES = ["request", "response", "note"];
	let narrowPane = "request";
	let sidePane = "response";
	$: if (pending) showSide("response");
	$: if (narrowPane !== "request") sidePane = narrowPane;
	$: narrowIndex = NARROW_PANES.indexOf(narrowPane);
	function showSide(pane) {
		sidePane = pane;
		if (narrowPane !== "request" || pending) narrowPane = pane;
	}
	/** Shows the selected entry's note in the response's place, or the response again. */
	export function toggleNote() {
		const showing = $phoneWidth ? narrowPane === "note" : sidePane === "note";
		const pane = showing ? "response" : "note";
		sidePane = pane;
		narrowPane = pane;
	}
	let noteStatus = "saved";
	let hasNote = false;
	$: endText = selectedId ? launchEndText(launchOf(state, selectedId)) : null;
	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: theme = editorTheme($modeCurrent);
	$: httpExtensions = httpHighlighting({ mode: $marasiConfig.SyntaxMode });
	$: vimExtensions = $marasiConfig.VimEnabled ? editorVim() : [];
	// Long strings fold in both editors; a dot on Wrap lines says when a shown
	// one stopped the lines wrapping.
	let draftPaused = false;
	let responsePaused = false;
	const onDraftSuspend = (suspended) => (draftPaused = suspended);
	$: draftExtensions = [
		COMPACT_EDITOR_THEME,
		...httpExtensions,
		...hiddenHeaders({
			enabled: $hiddenHeadersState.enabled,
			matcher: $hiddenHeadersState.matcher,
			editable: true,
		}),
		...vimExtensions,
		longStrings({ wrap: $paneWrap.request, mode: $marasiConfig.WrapMode, onSuspend: onDraftSuspend }),
		...findMemory("launchpad:request"),
	];
	$: compare = compareView(state);
	$: comparing = !!compare?.comparing;

	const joined = joinedResponseStore.createPreview();
	onDestroy(() => joined.destroy());
	$: joined.sync({
		id: selectedId,
		active: Boolean(launchpad && !comparing && selectedId),
		hasResponse: Boolean(details?.Response || Number(selectedEntry?.StatusCode) > 0),
		sources: [selectedEntry?.Streamed, details?.Streamed, details?.Metadata?.streamed],
	});
	$: responseView = launchpadResponseView({ selectedId, details, endText, joinedResponse: $joined });
	const responseShown = createShownText();
	onDestroy(responseShown.destroy);
	$: if (responseView.kind === "response") responseShown.sync({ id: selectedId, text: responseView.text, on: $prettify.response });

	// The draft's own Prettify: an edit, so never the request's shared toggle.
	let draftEditor;
	let draftPrettify = { offered: false, prettified: false, pending: false };
	/** Ends the draft's scan: what is launched is the text on show, and it stays. */
	export const cancelPrettify = () => draftEditor?.cancelPrettify();

	let comparePane;
	/**
	 * Starts compare from the selected entry (or the latest) as A, or closes
	 * it. Needs at least two entries.
	 */
	export function toggleCompare() {
		if (compare) return store.closeCompare();
		if (entries.length < 2) return;
		store.startCompare(selectedId ?? entries[entries.length - 1].ID);
	}
	/** Flips the diff between Request and Response while comparing. */
	export function toggleCompareView() {
		comparePane?.toggleTab();
	}
	/** Turns Prettify over for the focused pane or both, or for the side Compare shows. */
	export function togglePrettify() {
		if (comparing) return comparePane.togglePrettify();
		const answered = responseView.kind === "response";
		const side = focusedSide() ?? (!answered ? "request" : !draftPrettify.offered ? "response" : null);
		if (side === "request") return draftEditor?.togglePrettify();
		if (side === "response") return prettify.toggle("response");
		const on = !(draftPrettify.prettified && $prettify.response);
		draftEditor.setPrettify(on);
		prettify.set("response", on);
	}
	/** Turns Wrap lines over for the focused pane or both, or for the side Compare shows. */
	export function toggleWrap() {
		if (comparing) return comparePane.toggleWrap();
		paneWrap.toggle(focusedSide());
	}
	/** Toggles the response pane between Raw HTTP and Rendered preview. */
	export function toggleRender() {
		if (comparing || responseView.kind !== "response") return;
		responseMode = responseMode === "render" ? "raw" : "render";
	}

	let editing = false;
	let nameInput = "";
	let descriptionInput = "";
	let nameField;
	/** Opens inline rename and description editing for the open launchpad. */
	export function startEdit() {
		if (!launchpad) return;
		nameInput = launchpad.Name;
		descriptionInput = launchpad.Description;
		editing = true;
		queueMicrotask(() => nameField?.focus());
	}
	export function toggleEdit() {
		if (editing) editing = false;
		else startEdit();
	}
	async function saveEdit() {
		await store.updateLaunchpad(launchpadId, {
			name: nameInput.trim() || launchpad.Name,
			description: descriptionInput.trim(),
		});
		editing = false;
	}
	function onEditKey(event) {
		if (event.key === "Enter") saveEdit();
		if (event.key === "Escape") editing = false;
	}
	$: launchpadId, (editing = false);
	// Rename… in the launchpad menu can rename this launchpad while the edit
	// is open; the name input follows, so saving doesn't restore the old name.
	let shownName;
	$: followName(launchpad?.Name);
	function followName(name) {
		if (name === shownName) return;
		if (editing) nameInput = name;
		shownName = name;
	}
</script>

{#if !launchpad}
	<div class="lp-empty flex h-full flex-col items-center justify-center opacity-60">
		<h3 class="text-xl font-bold">No launchpad selected</h3>
		<p class="text-sm">Create one with + in the sidebar, or send a request from the Ledger.</p>
	</div>
{:else}
	<div class="flex h-full min-h-0 flex-col">
		<header class="lp-topbar flex items-center gap-3 border-b border-surface-500/30 bg-surface-50 px-3 py-2 dark:bg-surface-900">
			<div class="min-w-0 flex-1">
				{#if editing}
					<div class="lp-edit flex items-center gap-2">
						<input
							bind:this={nameField}
							class="input h-8 w-56 text-sm font-bold"
							bind:value={nameInput}
							placeholder="Launchpad name"
							aria-label="Launchpad name"
							on:keydown={onEditKey}
						/>
						<input
							class="input h-8 flex-1 text-sm"
							bind:value={descriptionInput}
							placeholder="Description"
							aria-label="Launchpad description"
							on:keydown={onEditKey}
						/>
						<button class="btn btn-sm {primary} px-2" aria-label="Save" title="Save" on:click={saveEdit}>
							<Check size={16} />
						</button>
						<button class="btn btn-sm variant-soft px-2" aria-label="Cancel" title="Cancel" on:click={() => (editing = false)}>
							<X size={16} />
						</button>
					</div>
				{:else}
					<div class="flex items-center gap-2">
						<h2 class="truncate text-base font-bold">{launchpad.Name}</h2>
						<button
							class="opacity-50 hover:opacity-100"
							aria-label="Rename launchpad"
							title="Rename and describe"
							on:click={startEdit}
						>
							<Pencil size={14} />
						</button>
					</div>
					<p class="truncate text-xs opacity-60">
						{launchpad.Description || "No description"}
						{#if entries.length > 0}
							· entry {entryIndex + 1} of {entries.length}
						{/if}
					</p>
				{/if}
			</div>

			{#if dirty && !comparing}
				<button
					class="lp-icon-btn btn btn-sm {neutral}"
					title="Revert the draft to the entry it was seeded from"
					aria-label="Revert draft"
					on:click={() => store.revertDraft(launchpadId)}
				>
					<span class="btn-content"><RotateCcw size={14} class="mr-1" /> <span class="lp-btn-label">Revert draft</span></span>
				</button>
			{/if}
			<button
				class="lp-compare-toggle lp-icon-btn btn btn-sm {compare ? primary : 'variant-soft'}"
				aria-label={compare ? "Close compare" : "Compare"}
				disabled={!compare && entries.length < 2}
				title={entries.length < 2 ? "Compare needs at least two entries" : compare ? "Close compare (Esc)" : "Compare the selected entry with another"}
				on:click={toggleCompare}
			>
				<span class="btn-content"
					><GitCompare size={14} class="mr-1" /><span class="lp-btn-label">{compare ? "Close compare" : "Compare"}</span></span
				>
			</button>
			<div class="lp-https flex items-center gap-2">
				<span class="text-sm font-bold">HTTPS</span>
				<SlideToggle
					name="TLS Toggle"
					size="sm"
					checked={draft?.useHttps ?? true}
					on:change={(e) => store.setUseHttps(launchpadId, e.target.checked)}
				/>
			</div>
			{#if pending}
				<button class="lp-cancel btn btn-sm {primary}" title="Cancel the pending launch" on:click={onCancel}>
					<ProgressRadial width="w-4" stroke={100} meter={$modeCurrent ? "stroke-primary-500" : "stroke-surface-50"} track="stroke-surface-500/30" />
					<span class="ml-2">Cancel</span>
				</button>
			{:else}
				<button class="lp-launch btn btn-sm {primary}" disabled={!draft || launchDisabled} on:click={onLaunch}>
					<Send size={14} class="mr-2" /> Launch
				</button>
			{/if}
			<button
				class="btn btn-sm variant-soft px-2"
				aria-label="Delete launchpad"
				title={pending ? DELETE_LAUNCHPAD_PENDING_HINT : "Delete launchpad"}
				disabled={pending}
				on:click={onDelete}
			>
				<span class="flex h-5 items-center"><Trash2 size={16} /></span>
			</button>
		</header>

		<LaunchpadCompare bind:this={comparePane} {store} />
		{#if !comparing}
			<PaneTabs
				tabs={[
					{ id: "request", label: dirty ? "Request draft" : "Request" },
					{ id: "response", label: "Response" },
					{ id: "note", label: "Note" },
				]}
				bind:active={narrowPane}
			/>
		{/if}
		<div
			class="lp-panes grid min-h-0 flex-1 grid-cols-2"
			class:hidden={comparing}
			style="--pane-index: {narrowIndex}"
			use:swipePanes={{
				index: narrowIndex,
				count: NARROW_PANES.length,
				enabled: () => $phoneWidth,
				onChange: (next) => (narrowPane = NARROW_PANES[next]),
				pullLeft: pullDock,
			}}
		>
			<section class="lp-pane-request flex min-h-0 min-w-0 flex-col border-r border-surface-500/30" data-chef-pane data-pane-side="request">
				<div class="lp-pane-bar flex h-7 flex-none items-center justify-between border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900">
					<span class="lp-request-title font-bold">
						{dirty ? "Request draft" : "Request"}
						{#if dirty}<span class="ml-1 text-warning-500" title="Unsaved draft">●</span>{/if}
					</span>
					<span class="flex items-center gap-3 self-stretch">
						{#if draft}<PaneToggles
								side="request"
								context="launchpad"
								prettifiable={draftPrettify.offered}
								prettified={draftPrettify.prettified}
								busy={draftPrettify.pending}
								on:prettify={() => draftEditor.togglePrettify()}
								wrapPaused={draftPaused}
							/>{/if}
						{#if draft}<SendToChefButton />{/if}
					</span>
				</div>
				<!-- svelte-ignore a11y-no-static-element-interactions -->
				<div class="lp-editor lp-scroll min-h-0 flex-1 overflow-auto dark:bg-[#282c34]" on:focusin={onEditorFocus}>
					{#key launchpadId}
						<EditableText
							bind:this={draftEditor}
							bind:status={draftPrettify}
							id="launchpad:{launchpadId}"
							value={draft?.raw ?? ""}
							on:change={(e) => store.updateDraft(launchpadId, e.detail)}
							class="text-xs"
							{theme}
							extensions={draftExtensions}
						/>
					{/key}
				</div>
			</section>
			<section class="lp-pane-response flex min-h-0 min-w-0 flex-col" class:lp-side-off={sidePane !== "response"} data-chef-pane data-pane-side="response">
				<!-- The bar keeps one line: the status never wraps, and when the pane
				     is narrow (half of the unfolded iPhone Duo) the Browser view label
				     gives way first, down to its icon. -->
				<div class="lp-pane-bar flex h-7 flex-none items-center justify-between gap-3 border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900">
					<span class="flex flex-none items-center self-stretch whitespace-nowrap font-bold">
						<span class="lp-side-switch -ml-3 mr-2 flex self-stretch"
							><ResponseNoteSwitch active={sidePane} {hasNote} {noteStatus} on:change={(event) => showSide(event.detail)} /></span
						>
						<span class="lp-side-label">Response</span>
						{#if details?.Response}
							<!-- One flex item, so its spaces stay; the leading dot only follows the phone's label. -->
							<span class="lp-response-status"
								><span class="lp-side-label">&nbsp;·&nbsp;</span><span class={statusClass(details.Response.StatusCode)}
									>{details.Response.StatusCode}</span
								>&nbsp;· {details.Response.Length} B</span
							>
						{/if}
					</span>
					<span class="flex min-w-0 items-center gap-3 self-stretch">
					{#if responseView.kind === "response"}
						<ResponseModeToggle bind:mode={responseMode} actionId="launchpad.toggle-render" />
						<PaneToggles
							side="response"
							context="launchpad"
							wrapPaused={responsePaused && responseMode !== "render"}
							disabled={responseMode === "render"}
						/>
					{/if}
					{#if details?.Response && responseMode !== "render"}<SendToChefButton />{/if}
					{#if selectedId}
						<button
							class="lp-browser-view flex min-w-0 items-center gap-1 opacity-60 hover:opacity-100 disabled:opacity-30"
							title={browserViewOff ?? "Copy the URL that shows this response in a browser that uses Marasi's proxy"}
							disabled={!!browserViewOff}
							on:click={onBrowserView}
						>
							<Globe size={12} class="flex-none" /> <span class="truncate">Browser view</span>
						</button>
					{/if}
					</span>
				</div>
				<div class="lp-response flex min-h-0 flex-1 flex-col dark:bg-[#282c34]">
					{#if responseView.kind === "ended-empty"}
						<p class="lp-launch-end p-4 text-sm {responseView.endText === 'Cancelled' ? 'opacity-60' : 'text-error-500'}">
							{responseView.endMessage}
						</p>
					{:else if responseView.kind === "waiting"}
						<p class="p-4 text-sm opacity-60">Waiting for the response…</p>
					{:else if responseView.kind === "response"}
						{#if responseView.endText}
							<p
								class="lp-launch-end flex-none border-b border-surface-500/30 bg-surface-50 px-3 py-1 text-2xs dark:bg-surface-900 {responseView.endText === 'Cancelled'
									? 'opacity-70'
									: 'text-error-500'}"
							>
								{responseView.endText}
							</p>
						{/if}
						{#if responseMode === "render"}
							<ResponseRenderPane
								rawBytes={$joined != null ? null : (details?.Response?.RawBytes ?? null)}
								rawText={responseView.text}
								contentType={details?.Response?.ContentType ?? selectedEntry?.ContentType ?? ""}
								statusCode={details?.Response?.StatusCode ?? selectedEntry?.StatusCode ?? 0}
								truncated={Boolean(details?.Metadata?.body_cut_short || details?.Metadata?.body_too_large)}
								canBrowserView={!browserViewOff}
								{onBrowserView}
								onShowRaw={() => (responseMode = "raw")}
							/>
						{:else}
							<div class="flex min-h-0 flex-1 flex-col pt-[3px]">
								<ShownText
									findKey="launchpad:response"
									shown={$responseShown}
									onAnyway={responseShown.prettifyAnyway}
									syntaxMode={$marasiConfig.SyntaxMode}
									wrap={$paneWrap.response}
									on:suspend={(event) => (responsePaused = event.detail)}
								/>
							</div>
						{/if}
					{:else if responseView.kind === "loading"}
						<p class="p-4 text-sm opacity-60">Loading…</p>
					{:else}
						<p class="p-4 text-sm opacity-60">Launch the draft to see a response.</p>
					{/if}
				</div>
			</section>
			<section class="lp-pane-note flex min-h-0 min-w-0 flex-col" class:lp-side-off={sidePane !== "note"}>
				<div class="lp-pane-bar flex h-7 flex-none items-center justify-between border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900">
					<span class="flex items-center self-stretch font-bold">
						<span class="lp-side-switch -ml-3 mr-2 flex self-stretch"
							><ResponseNoteSwitch active={sidePane} {hasNote} {noteStatus} on:change={(event) => showSide(event.detail)} /></span
						>
						<span class="lp-side-label">Note</span>
					</span>
					{#if noteStatus !== "saved"}
						<span class="lp-note-status text-2xs {noteStatus === 'failed' ? 'text-error-500' : 'text-warning-500'}" role="status"
							>{noteStatus === "failed" ? "Not saved" : noteStatus === "saving" ? "Saving…" : "Edited"}</span
						>
					{/if}
				</div>
				<div class="lp-note lp-scroll min-h-0 flex-1 overflow-hidden bg-white pt-1 dark:bg-[#282c34]">
					<PairNote id={selectedId ?? null} findKey="launchpad:note" empty="Select an entry to see its note." bind:status={noteStatus} bind:hasNote />
				</div>
			</section>
		</div>
	</div>
{/if}

<style>
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* Response and Note share the right-hand column; the one not picked hides. */
	:global(.lp-panes > .lp-side-off) {
		display: none;
	}
	:global(.lp-side-label) {
		display: none;
	}
	@media (max-width: 40rem) {
		/* A phone shows one pane at a time, Request | Response | Note, on a
		   track the tabs and a horizontal swipe move (paneSwipe.js). While a
		   finger drags, --swipe-dx follows it with no transition. */
		:global(html.mobile .lp-panes:not(.hidden)) {
			display: flex;
			overflow: hidden;
			touch-action: pan-y;
		}
		:global(html.mobile .lp-panes > section),
		:global(html.mobile .lp-panes > .lp-side-off) {
			display: flex;
			flex: 0 0 100%;
			border-right-width: 0;
			transform: translate3d(calc(var(--pane-index, 0) * -100% + var(--swipe-dx, 0px)), 0, 0);
			transition: transform 250ms cubic-bezier(0.22, 1, 0.36, 1);
			will-change: transform;
		}
		:global(html.mobile .lp-panes[data-swiping] > section) {
			transition: none;
		}
		:global(html.mobile .lp-side-switch) {
			display: none;
		}
		/* The tabs name the panes, so the bars drop their titles, and the
		   bar goes when nothing is left in it. */
		:global(html.mobile .lp-request-title) {
			display: none;
		}
		:global(html.mobile .lp-pane-bar:not(:has(button:not(.lp-side-switch button), .lp-response-status, .lp-note-status))) {
			display: none;
		}
		:global(html.mobile .lp-topbar) {
			flex-wrap: wrap;
			row-gap: 0.5rem;
		}
		:global(html.mobile .lp-topbar > :first-child) {
			flex-basis: 100%;
		}
	}
	/* The narrow mobile Launchpad header: the name on its own row, then one row
	   of controls, every one the same height. Compare and Revert draft drop
	   to their icons (each keeps its label for VoiceOver) and Launch takes
	   the room left, but never less than its label: where the row is too
	   short (a large text size) it wraps to a second row beside Delete
	   rather than spilling its label over the edge. The row keeps the
	   header's right padding, so Delete stays clear of the screen's edge.
	   Renaming stacks the name and description fields. */
	@media (max-width: 40rem) {
		:global(html.mobile .lp-topbar) {
			column-gap: 0.5rem;
		}
		:global(html.mobile .lp-topbar > .btn),
		:global(html.mobile .lp-topbar > .lp-https) {
			height: 2.25rem;
			margin: 0;
		}
		:global(html.mobile .lp-topbar > .btn) {
			min-width: 2.25rem;
			justify-content: center;
		}
		:global(html.mobile .lp-btn-label) {
			display: none;
		}
		:global(html.mobile .lp-empty) {
			padding: 0 1rem;
			text-align: center;
		}
		:global(html.mobile .lp-icon-btn svg) {
			margin-right: 0;
		}
		:global(html.mobile .lp-topbar > .lp-launch),
		:global(html.mobile .lp-topbar > .lp-cancel) {
			flex: 1 1 0;
			min-width: auto;
		}
		:global(html.mobile .lp-edit) {
			flex-wrap: wrap;
		}
		:global(html.mobile .lp-edit > input) {
			flex: 1 0 100%;
			width: auto;
		}
	}
</style>
