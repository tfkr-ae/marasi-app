<script>
	// Shared editor/loading/waiting pane body for Request, Response, Note, and
	// Metadata, used by both widescreen LedgerDrawer and narrow DrawerMobileStage.
	// The drawer's headers carry each editor's find icon, so the editors leave
	// out their own magnifier.
	import { createEventDispatcher } from "svelte";
	import { javascript } from "@codemirror/lang-javascript";
	import DrawerEditor from "./DrawerEditor.svelte";
	import ShownText from "../prettify/ShownText.svelte";
	import DrawerNote from "./DrawerNote.svelte";
	import ResponseRenderPane from "../render/ResponseRenderPane.svelte";
	import { X } from "lucide-svelte";
	import { laneOf } from "./matchedIn.js";

	/** "request" | "response" | "note" | "metadata" */
	export let kind;
	export let details = undefined;
	/** What the request or response pane shows (`createShownText`'s state), and its `prettifyAnyway`. */
	export let shown = undefined;
	export let onAnyway = () => {};
	/** The raw response, for Render. */
	export let responseText = "";
	export let syntaxMode = undefined;
	export let wrap = false;
	export let hasResponse = false;
	export let hasResponseBody = false;
	export let responseMode = "raw";
	export let rawResponseBytes = null;
	export let responseContentType = "";
	export let responseStatusCode = 0;
	export let responseTruncated = false;
	export let canBrowserView = false;
	export let onBrowserView = null;
	export let onShowRaw = () => {};
	export let note = undefined;
	export let noteFor = null;
	export let noteVersion = 0;
	export let saveNote = null;
	export let metadata = null;
	/**
	 * The Ledger query's marks: { terms, lanes }, the terms by lane key
	 * (laneTerms in matchedIn.js) and whether the pair matched in each lane.
	 */
	export let match = null;

	const dispatch = createEventDispatcher();
	const jsonLanguage = javascript();
	const message = "p-3 text-2xs opacity-50";

	// The pane's marks, and how many its editor's text has.
	$: terms = match?.terms?.[kind] ?? null;
	$: color = laneOf(kind)?.color;
	// Forgotten only when the terms or the pane change: `match` is a new object
	// on every pair, and the editor may report before the pane's updates run.
	let count = null;
	let countFor = null;
	$: if (countFor?.terms !== terms || countFor?.kind !== kind) {
		countFor = { terms, kind };
		count = null;
	}
	// The count is the shown text's, so it goes with it.
	$: if (shown && shown.doc === null) count = null;
	// Each new text, or the pair read again (the drawer reopened on it),
	// brings the notice back after it was dismissed.
	let dismissed = false;
	$: details, (dismissed = false);
	const onMatches = (e) => {
		count = e.detail;
		dismissed = false;
	};
	// Marasi matched the body, but Prettify reshaped it so the terms don't.
	// The pane floats a notice over its foot, which moves nothing, and reports
	// it (`prettifyhides`, the lane's colour or null) so the drawer also marks
	// its Prettify controls.
	$: hidden =
		Boolean(shown?.prettified) &&
		count === 0 &&
		Boolean(terms?.length) &&
		Boolean(match?.lanes?.[kind]) &&
		(kind === "request" || (kind === "response" && responseMode !== "render"));
	$: dispatch("prettifyhides", hidden ? color : null);
</script>

{#if hidden && !dismissed}
	<div
		class="ledger-drawer-match-note absolute bottom-3 left-3 right-5 z-10 flex items-center gap-2 border-l-2 bg-surface-100 py-1 pl-2.5 pr-1 text-2xs shadow-lg dark:bg-surface-800 sm:left-auto sm:max-w-[22rem]"
		style="border-left-color: {color}"
		role="status"
	>
		<span class="min-w-0 flex-1 truncate">Prettify hides the match</span>
		<button type="button" class="flex-none px-1 text-primary-500 hover:underline" on:click={() => dispatch("prettify", false)}>Turn off Prettify</button>
		<button
			type="button"
			class="flex h-5 w-5 flex-none items-center justify-center opacity-60 hover:bg-surface-200-700-token hover:opacity-100"
			title="Dismiss"
			aria-label="Dismiss"
			on:click={() => (dismissed = true)}><X size={12} /></button
		>
	</div>
{/if}

{#if kind === "request"}
	{#if details === null}
		<p class={message}>Couldn't read this request.</p>
	{:else}
		<div class="relative flex h-full min-h-0 flex-1 flex-col">
			<ShownText
				findButton={false}
				findKey="ledger:request"
				shown={details === undefined ? { doc: null, skeleton: false, bodyLength: 0, tooLarge: 0 } : shown}
				{onAnyway}
				{syntaxMode}
				{wrap}
				matchTerms={terms}
				matchColor={color}
				on:matches={onMatches}
				on:suspend
			/>
			{#if details === undefined}
				<p role="status" aria-live="polite" class="pointer-events-none absolute inset-0 z-10 bg-surface-50 p-3 text-2xs text-dim-50 dark:bg-surface-900">Loading…</p>
			{/if}
		</div>
	{/if}
{:else if kind === "response"}
	{#if details !== undefined && responseMode === "render" && (hasResponseBody || hasResponse)}
		<ResponseRenderPane
			rawBytes={rawResponseBytes}
			rawText={responseText}
			contentType={responseContentType}
			statusCode={responseStatusCode}
			truncated={responseTruncated}
			{canBrowserView}
			{onBrowserView}
			{onShowRaw}
		/>
	{:else if details === undefined || hasResponseBody}
		<div class="relative flex h-full min-h-0 flex-1 flex-col">
			<ShownText
				findButton={false}
				findKey="ledger:response"
				shown={details === undefined ? { doc: null, skeleton: false, bodyLength: 0, tooLarge: 0 } : shown}
				{onAnyway}
				{syntaxMode}
				{wrap}
				matchTerms={terms}
				matchColor={color}
				on:matches={onMatches}
				on:suspend
			/>
			{#if details === undefined}
				<p role="status" aria-live="polite" class="pointer-events-none absolute inset-0 z-10 bg-surface-50 p-3 text-2xs text-dim-50 dark:bg-surface-900">Loading…</p>
			{/if}
		</div>
	{:else if details !== null}
		<p class={message}>Waiting for the response…</p>
	{/if}
{:else if kind === "note"}
	{#if note === undefined}
		<p class={message}>Loading the note…</p>
	{:else if note === null}
		<p class="p-3 text-2xs text-error-500" role="alert">Couldn't read the note.</p>
	{:else}
		{#key `${noteFor}:${noteVersion}`}
			<DrawerNote
				findButton={false}
				findKey="ledger:note"
				id={noteFor}
				text={note}
				save={saveNote}
				on:edit={(e) => dispatch("noteedit", e.detail)}
				on:status={(e) => dispatch("notestatus", e.detail)}
			/>
		{/key}
	{/if}
{:else if kind === "metadata"}
	<div class="ledger-drawer-metadata h-full min-h-0 flex-1">
		{#if metadata === null}
			<p class={message}>Loading…</p>
		{:else}
			<DrawerEditor
				findButton={false}
				findKey="ledger:metadata"
				value={metadata}
				lang={jsonLanguage}
				wrap
				matchTerms={terms}
				matchColor={color}
				on:matches={onMatches}
			/>
		{/if}
	</div>
{/if}
