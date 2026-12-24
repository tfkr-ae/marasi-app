<script context="module">
	// Whether Raw shows line endings, kept across page visits.
	let keptEndings = true;
</script>

<script>
	// The Launchpad workspace: top bar, then the Launchpad draft and the
	// selected entry's response side by side at full width. It reads the
	// store and calls its methods; confirmations belong to the page.
	import { onDestroy, tick } from "svelte";
	import SendToChefButton from "../tools/cyberchef/SendToChefButton.svelte";
	import { httpHighlighting } from "../httpHighlight.js";
	import { editorTheme } from "../editorTheme.js";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";
	import { findMemory } from "../editorFindMemory.js";
	import { editorVim } from "../editorVimApp.js";
	import { modeCurrent, ProgressRadial, SlideToggle } from "@skeletonlabs/skeleton";
	import { Check, GitCompare, Pencil, RotateCcw, Send, SlidersHorizontal, Trash2, X } from "lucide-svelte";
	import { marasiConfig, paneWrap, prettify } from "../../stores";
	import { hiddenHeadersState } from "../../stores/hiddenHeadersStore.js";
	import { focusedSide } from "../focusedSide.js";
	import { prettifyStep } from "../paneToggles.js";
	import PaneToggles from "../components/PaneToggles.svelte";
	import EditableText from "../prettify/EditableText.svelte";
	import { lengthFollows } from "../prettify/lengthFollows.js";
	import { lineEndingMarks } from "../prettify/lineEndingMarks.js";
	import ShownText from "../prettify/ShownText.svelte";
	import { createShownText } from "../prettify/shownText.js";
	import { hiddenHeaders } from "../hiddenHeaders.js";
	import { longStrings } from "../longStrings.js";
	import { advancedShown, connectionsOf, httpsOf, isDraftDirty, launchOf, needsMarasiUpdate, offersSent, pendingLaunchOf, sendOf, sendProblemOf, sentOf, sentText, viewOf } from "../../stores/launchpadStore";
	import { joinedResponseStore } from "../../stores/joinedResponseStore.js";
	import { DELETE_LAUNCHPAD_PENDING_HINT } from "../launchPending.js";
	import { browserViewRefusal } from "../browserView.js";
	import { compareView } from "./compare.js";
	import { durationText, launchEndText, neutralVariant, primaryVariant, responseMillis, toggleVariant } from "./format.js";
	import { howText } from "./entrySent.js";
	import { launchpadResponseView } from "./responseView.js";
	import { encodeBase64Bytes, encodeUtf8 } from "../service/bytes.js";
	import LaunchpadCompare from "./LaunchpadCompare.svelte";
	import PaneTabs from "../components/PaneTabs.svelte";
	import SegmentedControl from "../components/SegmentedControl.svelte";
	import HexPane from "./HexPane.svelte";
	import RequestFoot from "./RequestFoot.svelte";
	import ResponseFoot from "./ResponseFoot.svelte";
	import TargetPane from "./TargetPane.svelte";
	import TargetStrip from "./TargetStrip.svelte";
	import { menuDispatcher } from "../keybindings/app.js";
	import { shortcutTooltip } from "../ledger/drawerPresentation.js";
	import ResponseBar from "./ResponseBar.svelte";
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
	/** (text) => {}: the store refused to leave Hex or Advanced, for this reason. */
	export let onRefused = () => {};
	export let launchDisabled = false;
	/** { connect, reconnect, disconnect }: a launch connection's, each with its toasts. */
	export let connectionActions;
	/** The dock's swipe handoff: a right swipe on the first pane opens the dock. */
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
	// While Advanced is on, a phone has the Target pane too, before Request.
	$: hasTargetPane = state.advanced && $phoneWidth;
	$: narrowPanes = [...(hasTargetPane ? ["target"] : []), "request", "response", "note"];
	let narrowPane = "request";
	let sidePane = "response";
	$: followLaunch(launchpadId, state.latestLaunchByLaunchpad[launchpadId], pending);
	$: if (narrowPane === "response" || narrowPane === "note") sidePane = narrowPane;
	$: if (narrowPane === "target" && !hasTargetPane) narrowPane = "request";
	$: narrowIndex = narrowPanes.indexOf(narrowPane);
	function showSide(pane) {
		sidePane = pane;
		if (narrowPane !== "request") narrowPane = pane;
	}
	// A new launch shows its response, and so does a launchpad opened while
	// one is pending. A quick launch is never drawn pending, so the store's
	// latest launch says that there was one.
	let followed = { launchpadId: undefined, launch: undefined };
	function followLaunch(launchpadId, launch, pending) {
		const shows = launchpadId === followed.launchpadId ? launch !== followed.launch : pending;
		followed = { launchpadId, launch };
		if (shows) sidePane = narrowPane = "response";
	}
	/** Shows the selected entry's note in the response's place, or the response again. */
	export function toggleNote() {
		const showing = $phoneWidth ? narrowPane === "note" : sidePane === "note";
		const pane = showing ? "response" : "note";
		sidePane = pane;
		narrowPane = pane;
	}

	// Advanced: how the draft is sent (sending.js). The rules are the store's.
	$: send = sendOf(state, launchpadId);
	$: sendProblem = sendProblemOf(state, launchpadId);
	$: needsUpdate = needsMarasiUpdate(state);
	$: advancedTitle = shortcutTooltip("Advanced: target and exact bytes", "launchpad.toggle-advanced", $menuDispatcher);
	// Where the launch goes is read from what it sends, in Hex too.
	$: sending = draft && { ...draft, raw: sentText(draft) };
	$: targetProblem = sendProblem?.field === "hex" ? null : sendProblem;
	// The launch connection, and what both of the target's controls show of it.
	$: connections = { ...connectionsOf(state, launchpadId), actions: connectionActions };
	$: connection = connections.current;
	// HTTP, Raw or Hex: three ways to write and send one draft.
	$: hasViews = advancedShown(state);
	$: view = viewOf(state, launchpadId);
	$: exact = view !== "http";
	$: hex = view === "hex" ? draft.hex : null;
	$: viewTitle = (text) => shortcutTooltip(text, "launchpad.toggle-raw", $menuDispatcher);
	$: views = [
		{ value: "http", label: "HTTP", title: viewTitle("Through the proxy, with extensions and Checkpoint. Marasi corrects its framing") },
		{ value: "raw", label: "Raw", title: viewTitle("The exact bytes, straight to the target") },
		{ value: "hex", label: "Hex", title: "The exact bytes in hex, straight to the target" },
	];
	// How the open entry was sent. A plain one says so only with Advanced on.
	$: how = sentOf(state, launchpadId);
	$: sent = how && (hasViews || !how.plain) ? howText(how, state.connections.find((item) => item.ID === how.connectionId)) : null;
	$: useSent = offersSent(state, launchpadId) ? () => store.useSent(launchpadId) : null;
	const refuse = (reason) => reason && onRefused(reason);
	// The text editor stays mounted under Hex and takes what is typed there as
	// its own edits, so undo in HTTP and Raw takes them back.
	function typeHex(typed, undone) {
		const text = store.updateHex(launchpadId, typed);
		if (text !== null) draftEditor?.replaceText(text, { alone: undone });
	}
	// A scan would change the text after the switch.
	$: if (exact) draftEditor?.cancelPrettify();
	let showEndings = keptEndings;
	$: keptEndings = showEndings;
	const followLength = (isMessage) => lengthFollows(isMessage, () => !exact);
	let targetControls;
	/** Turns Advanced on and focuses the target, in its pane on a phone. */
	export async function focusTarget() {
		if (!launchpad || comparing) return;
		store.setAdvanced(true);
		if ($phoneWidth) narrowPane = "target";
		await tick();
		targetControls?.focus();
	}
	/** Switches the draft between HTTP and Raw, turning Advanced on. */
	export function toggleRaw() {
		if (launchpad && !comparing) refuse(store.toggleRaw(launchpadId));
	}
	/** Turns Advanced on or off. */
	export const toggleAdvanced = () => refuse(store.setAdvanced(!state.advanced));

	let noteStatus = "saved";
	let hasNote = false;
	$: endText = selectedId ? launchEndText(launchOf(state, selectedId)) : null;
	// The response's time, from the pair's details, or its row's while they load.
	$: responseTime = details?.Response
		? durationText(
				responseMillis(
					details.Request?.RequestedAt ?? selectedEntry?.RequestedAt,
					details.Response.RespondedAt ?? selectedEntry?.RespondedAt,
				),
			)
		: "";
	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: theme = editorTheme($modeCurrent);
	// A find would miss bytes over two rows.
	$: hexTheme = editorTheme($modeCurrent, { findButton: false });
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
			enabled: $hiddenHeadersState.enabled && !exact,
			matcher: $hiddenHeadersState.matcher,
			editable: true,
		}),
		...vimExtensions,
		longStrings({ wrap: $paneWrap.request, mode: $marasiConfig.WrapMode, onSuspend: onDraftSuspend }),
		...findMemory("launchpad:request"),
		...(view === "raw" && showEndings ? lineEndingMarks : []),
	];
	$: targetPaneOpen = Boolean($phoneWidth && hasTargetPane && !comparing && narrowPane === "target" && draft);
	$: if (typeof document !== "undefined") {
		document.documentElement.classList.toggle("lp-target-pane-open", targetPaneOpen);
	}
	onDestroy(() => {
		if (typeof document !== "undefined") {
			document.documentElement.classList.remove("lp-target-pane-open");
		}
	});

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
	$: responseView = launchpadResponseView({ selectedId, details, endText, joinedResponse: $joined, completed: launchOf(state, selectedId)?.Status === "completed" });
	// The reply in Hex: a choice in the response's foot, so only while that
	// shows. It takes the place of Raw and Render.
	let replyInHex = false;
	$: hasReply = responseView.kind === "response" && Boolean(responseView.text);
	$: replyHex = replyInHex && hasReply && sent !== null;
	function showReplyAs(mode) {
		replyInHex = mode === "hex";
		responseMode = mode === "render" ? "render" : "raw";
	}
	const replyBase64 = (joined, details) => encodeBase64Bytes(joined != null ? encodeUtf8(joined) : details?.Response?.RawBytes);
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
	const nextPrettify = () =>
		prettifyStep({
			focused: focusedSide(),
			editable: "request",
			offered: draftPrettify.offered && !exact,
			shows: responseView.kind === "response" && !replyHex,
			own: draftPrettify.prettified,
			shared: $prettify.response,
		});
	/** Whether `togglePrettify` would do anything. */
	export const prettifyOffered = () => (comparing ? comparePane.prettifyOffered() : Object.keys(nextPrettify()).length > 0);
	/** Turns Prettify over for the focused pane or both, or for the side Compare shows. */
	export function togglePrettify() {
		if (comparing) return comparePane.togglePrettify();
		const { own, shared } = nextPrettify();
		if (shared !== undefined) prettify.set("response", shared);
		// Alone, it also ends a running scan, as the button does.
		if (own !== undefined) shared === undefined ? draftEditor.togglePrettify() : draftEditor.setPrettify(own);
	}
	/** Turns Wrap lines over for the focused pane or both, or for the side Compare shows. */
	export function toggleWrap() {
		if (comparing) return comparePane.toggleWrap();
		paneWrap.toggle(focusedSide());
	}
	/** Toggles the response pane between Raw HTTP and Rendered preview. */
	export function toggleRender() {
		if (comparing || responseView.kind !== "response") return;
		showReplyAs(responseMode === "render" ? "raw" : "render");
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
					class="lp-revert lp-icon-btn btn btn-sm {neutral}"
					title="Revert the draft to the entry it was seeded from"
					aria-label="Revert draft"
					on:click={() => store.revertDraft(launchpadId)}
				>
					<span class="btn-content"><RotateCcw size={14} class="mr-1" /> <span class="lp-btn-label">Revert draft</span></span>
				</button>
			{/if}
			<button
				class="lp-compare-toggle lp-icon-btn btn btn-sm {toggleVariant($modeCurrent, !!compare)}"
				aria-label={compare ? "Close compare" : "Compare"}
				disabled={!compare && entries.length < 2}
				title={entries.length < 2 ? "Compare needs at least two entries" : compare ? "Close compare (Esc)" : "Compare the selected entry with another"}
				on:click={toggleCompare}
			>
				<span class="btn-content"
					><GitCompare size={14} class="mr-1" /><span class="lp-btn-label">{compare ? "Close compare" : "Compare"}</span></span
				>
			</button>
			<button
				class="lp-advanced btn btn-sm h-8 w-8 flex-none p-0 {toggleVariant($modeCurrent, state.advanced)}"
				aria-label="Advanced"
				aria-pressed={state.advanced}
				title={advancedTitle}
				on:click={toggleAdvanced}
			>
				<SlidersHorizontal size={16} />
			</button>
			<div class="lp-https flex items-center gap-2" title={connection ? "Set when the connection opened" : undefined}>
				<span class="text-sm font-bold">HTTPS</span>
				<SlideToggle
					name="TLS Toggle"
					size="sm"
					checked={httpsOf(state, launchpadId)}
					disabled={!!connection}
					on:change={(e) => store.setUseHttps(launchpadId, e.target.checked)}
				/>
			</div>
			{#if pending}
				<button class="lp-cancel btn btn-sm {primary}" title="Cancel the pending launch" on:click={onCancel}>
					<ProgressRadial width="w-4" stroke={100} meter={$modeCurrent ? "stroke-primary-500" : "stroke-surface-50"} track="stroke-surface-500/30" />
					<span class="ml-2">Cancel</span>
				</button>
			{:else}
				<button class="lp-launch btn btn-sm {primary}" disabled={!draft || launchDisabled || !!sendProblem} title={sendProblem?.text} on:click={onLaunch}>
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
		{#if state.advanced && !$phoneWidth && !comparing && draft}
			<TargetStrip bind:this={targetControls} {store} {launchpadId} draft={sending} {send} problem={targetProblem} {needsUpdate} {connections} />
		{/if}
		{#if !comparing}
			<PaneTabs
				tabs={[
					...(hasTargetPane ? [{ id: "target", label: "Target", invalid: !!targetProblem }] : []),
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
			data-pane={narrowPane}
			style="--pane-index: {narrowPanes.indexOf(narrowPane) - narrowPanes.indexOf('request')}"
			use:swipePanes={{
				index: narrowIndex,
				count: narrowPanes.length,
				enabled: () => $phoneWidth,
				onChange: (next) => (narrowPane = narrowPanes[next]),
				pullLeft: pullDock,
			}}
		>
			{#if hasTargetPane}
				<section class="lp-pane-target flex min-h-0 min-w-0 flex-col">
					{#if draft}<TargetPane bind:this={targetControls} {store} {launchpadId} draft={sending} {send} problem={targetProblem} {needsUpdate} {sent} onUse={useSent} {connections} />{/if}
				</section>
			{/if}
			<section class="lp-pane-request flex min-h-0 min-w-0 flex-col border-r border-surface-500/30" data-chef-pane data-pane-side="request">
				<div class="lp-pane-bar lp-request-bar flex h-7 flex-none items-center border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900" class:lp-has-views={hasViews}>
					<!-- With the views, the title and its dot keep their width, so the views stay put. A narrow pane drops the title's text. -->
					<span class="lp-request-title mr-2 flex-none font-bold">
						<span class="lp-request-label">{dirty && !hasViews ? "Request draft" : "Request"}</span>
						{#if dirty || hasViews}<span class="ml-1 text-warning-500" class:invisible={!dirty} title="Unsaved draft">●</span>{/if}
					</span>
					{#if hasViews && draft}
						<SegmentedControl label="Write and send as" options={views} value={view} onPick={(next) => refuse(store.setView(launchpadId, next))} />
					{/if}
					<span class="ml-auto flex items-center gap-3 self-stretch">
						{#if draft && !hex}<PaneToggles
								side="request"
								context="launchpad"
								prettifiable={draftPrettify.offered && !exact}
								prettified={draftPrettify.prettified}
								busy={draftPrettify.pending}
								on:prettify={() => draftEditor.togglePrettify()}
								wrapPaused={draftPaused}
							/>{/if}
						{#if draft}<span class="lp-request-chef flex"><SendToChefButton /></span>{/if}
					</span>
				</div>
				<!-- svelte-ignore a11y-no-static-element-interactions -->
				<div class="relative isolate flex min-h-0 flex-1 flex-col" on:focusin={onEditorFocus}>
					{#key launchpadId}
						<!-- Hex covers the text editor, which keeps its size: one without any would draw all of a long text at once. -->
						{#if hex}
							<div class="lp-editor lp-scroll absolute inset-0 overflow-auto dark:bg-[#282c34]">
								<HexPane base64={hex.base64} typed={hex.typed} onInput={typeHex} label="Request bytes in hex" theme={hexTheme} />
							</div>
						{/if}
						<div class="lp-editor lp-scroll min-h-0 flex-1 overflow-auto dark:bg-[#282c34]" class:invisible={hex}>
							<EditableText
								bind:this={draftEditor}
								bind:status={draftPrettify}
								id="launchpad:{launchpadId}"
								value={draft?.raw ?? ""}
								on:change={(e) => store.updateDraft(launchpadId, e.detail)}
								class="text-xs"
								{theme}
								{followLength}
								extensions={draftExtensions}
							/>
						</div>
					{/key}
				</div>
				{#if exact && draft}
					<RequestFoot
						raw={draft.raw}
						{hex}
						problem={sendProblem?.field === "hex" ? sendProblem.text : ""}
						wait={$phoneWidth ? null : send.wait}
						onWait={(wait) => store.setSend(launchpadId, { wait })}
						bind:showEndings
					/>
				{/if}
			</section>
			<section class="lp-pane-response flex min-h-0 min-w-0 flex-col" class:lp-side-off={sidePane !== "response"} data-chef-pane data-pane-side="response">
				<ResponseBar
					response={details?.Response ?? null}
					time={responseTime}
					mode={replyHex ? "hex" : responseMode}
					onMode={showReplyAs}
					hasMode={responseView.kind === "response"}
					prettifiable={!$responseShown.chunked}
					wrapPaused={responsePaused && responseMode !== "render"}
					hasEntry={!!selectedId}
					{browserViewOff}
					{onBrowserView}
				>
					<ResponseNoteSwitch slot="switch" active={sidePane} {hasNote} {noteStatus} on:change={(event) => showSide(event.detail)} />
				</ResponseBar>
				<div class="lp-response flex min-h-0 flex-1 flex-col dark:bg-[#282c34]">
					{#if responseView.kind === "ended-empty"}
						<p class="lp-launch-end p-4 text-sm {responseView.endText && responseView.endText !== 'Cancelled' ? 'text-error-500' : 'opacity-60'}">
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
						{:else if replyHex}
							<div class="lp-reply-hex lp-scroll min-h-0 flex-1 overflow-auto">
								{#key selectedId}<HexPane base64={replyBase64($joined, details)} label="Response bytes in hex" theme={hexTheme} />{/key}
							</div>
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
				{#if sent !== null}
					<ResponseFoot {sent} onUse={useSent} {hasReply} hex={replyHex} onHex={(on) => showReplyAs(on ? "hex" : "raw")} />
				{/if}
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
	/* In a narrow header (a small window, a large text size) Revert draft and
	   then Compare drop to their icons, so the launchpad's name keeps room. */
	.lp-topbar {
		container-type: inline-size;
	}
	/* Where HTTP | Raw | Hex doesn't fit beside the request bar's title and
	   buttons, the title's text goes, then Send to CyberChef (⌘K has it). */
	.lp-request-bar.lp-has-views {
		container: lp-request-bar / inline-size;
	}
	@container lp-request-bar (max-width: 19rem) {
		.lp-request-label {
			display: none;
		}
	}
	@container lp-request-bar (max-width: 16rem) {
		.lp-request-chef {
			display: none;
		}
	}
	@container (max-width: 40rem) {
		.lp-revert .lp-btn-label {
			display: none;
		}
		.lp-revert :global(svg) {
			margin-right: 0;
		}
	}
	@container (max-width: 36rem) {
		.lp-compare-toggle .lp-btn-label {
			display: none;
		}
		.lp-compare-toggle :global(svg) {
			margin-right: 0;
		}
	}
	@media (max-width: 40rem) {
		/* A phone shows one pane at a time, Request | Response | Note, on a
		   track the tabs and a horizontal swipe move (paneSwipe.js). While a
		   finger drags, --swipe-dx follows it with no transition. Advanced
		   puts Target left of Request, at --pane-index -1, so turning it on
		   or off leaves the others where they are. */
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
		}
		:global(html.mobile .lp-panes > .lp-pane-target) {
			margin-left: -100%;
		}
		/* Android's page doesn't move while the keyboard is up, as iOS's does,
		   so the pane ends above it, with Connect in reach. MainActivity sets
		   --keyboard-height, which counts the bottom bar under it. */
		:global(html.android .lp-panes > .lp-pane-target) {
			padding-bottom: max(0px, var(--keyboard-height, 0px) - var(--bottom-bar-height, 0px));
		}
		:global(html.mobile .lp-panes[data-swiping] > section) {
			transition: none;
			will-change: transform;
		}
		/* A toast sits above the Target pane's foot (TargetPane.svelte), so
		   Connect can be pressed again at once after it failed. */
		:global(html.mobile.lp-target-pane-open .snackbar-wrapper) {
			margin-bottom: calc(3.75rem + 1px);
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
		/* The Advanced button ends the name's row, so the row of launch
		   controls stays as it is. */
		:global(html.mobile .lp-topbar > :first-child) {
			order: -2;
			flex-basis: calc(100% - 3rem);
		}
		:global(html.mobile .lp-topbar > .lp-advanced) {
			order: -1;
			width: 2.25rem;
			height: 2.25rem;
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
