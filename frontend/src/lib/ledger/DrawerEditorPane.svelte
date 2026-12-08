<script>
	// Shared editor/loading/waiting pane body for Request, Response, Note, and
	// Metadata, used by both widescreen LedgerDrawer and narrow DrawerMobileStage.
	// The drawer's headers carry each editor's find icon, so the editors leave
	// out their own magnifier.
	import { createEventDispatcher } from "svelte";
	import { javascript } from "@codemirror/lang-javascript";
	import DrawerEditor from "./DrawerEditor.svelte";
	import DrawerNote from "./DrawerNote.svelte";
	import ResponseRenderPane from "../render/ResponseRenderPane.svelte";
	import { laneOf } from "./matchedIn.js";

	/** "request" | "response" | "note" | "metadata" */
	export let kind;
	export let details = undefined;
	export let bodies = { request: "", response: "" };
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
	export let note = null;
	export let noteFor = null;
	export let noteVersion = 0;
	export let saveNote = null;
	export let metadata = null;
	/**
	 * The Ledger query's marks: { terms, lanes }, the terms by lane key
	 * (laneTerms in matchedIn.js) and whether the pair matched in each lane.
	 */
	export let match = null;
	/** Whether the bodies show prettified, for the note that a match doesn't show. */
	export let prettify = false;

	const dispatch = createEventDispatcher();
	const jsonLanguage = javascript();
	const message = "p-3 text-2xs opacity-50";

	// The pane's marks, and how many its editor's text has.
	$: terms = match?.terms?.[kind] ?? null;
	$: color = laneOf(kind)?.color;
	let count = null;
	$: terms, kind, (count = null);
	const onMatches = (e) => (count = e.detail);
	// Marasi matched the body, but Prettify reshaped it so the terms don't.
	$: hidden = prettify && count === 0 && Boolean(terms?.length) && Boolean(match?.lanes?.[kind]);
</script>

{#if hidden && (kind === "request" || (kind === "response" && responseMode !== "render"))}
	<div class="ledger-drawer-match-note flex flex-none items-center gap-2 border-b border-surface-300-600-token px-3 py-1 text-2xs" role="status">
		<span class="h-1.5 w-1.5 flex-none rounded-full" style="background: {color}"></span>
		<span class="min-w-0 flex-1 truncate opacity-70">Prettify hides the match</span>
		<button type="button" class="flex-none text-primary-500 hover:underline" on:click={() => dispatch("prettify", false)}>Turn off Prettify</button>
	</div>
{/if}
{#if kind === "request"}
	{#if details === undefined}
		<p class={message}>Loading…</p>
	{:else if details === null}
		<p class={message}>Couldn't read this request.</p>
	{:else}
		<DrawerEditor
			findButton={false}
			findKey="ledger:request"
			value={bodies.request}
			lang="http"
			{syntaxMode}
			{wrap}
			matchTerms={terms}
			matchColor={color}
			on:matches={onMatches}
			on:suspend
		/>
	{/if}
{:else if kind === "response"}
	{#if details === undefined}
		<p class={message}>Loading…</p>
	{:else if responseMode === "render" && (hasResponseBody || hasResponse)}
		<ResponseRenderPane
			rawBytes={rawResponseBytes}
			rawText={bodies.response}
			contentType={responseContentType}
			statusCode={responseStatusCode}
			truncated={responseTruncated}
			{canBrowserView}
			{onBrowserView}
			{onShowRaw}
		/>
	{:else if hasResponseBody}
		<DrawerEditor
			findButton={false}
			findKey="ledger:response"
			value={bodies.response}
			lang="http"
			{syntaxMode}
			{wrap}
			matchTerms={terms}
			matchColor={color}
			on:matches={onMatches}
			on:suspend
		/>
	{:else if details !== null}
		<p class={message}>Waiting for the response…</p>
	{/if}
{:else if kind === "note"}
	{#if note === null}
		<p class={message}>Loading the note…</p>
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
