<script context="module">
	import { findMemory } from "../editorFindMemory.js";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";

	const requestFind = findMemory("checkpoint:request");
	const responseFind = findMemory("checkpoint:response");
</script>

<script>
	// The selected intercepted item: a top bar with its title and actions,
	// then the request | response split. The intercepted side is editable and
	// marked; the other side is context: "Not sent yet" for a held request,
	// the stored request a held response answers, a WebSocket message's
	// connection, or a stream message's or trailer block's pair. A stream
	// message or trailer block edits in MessageEditor; a head whose body
	// Marasi carries as stream messages says so. Confirmations and toasts
	// belong to the page. A right-click in either side's editor offers the
	// item's Forward, Drop and Revert edit after the selection's actions
	// (pairEditorMenu.js), as every pair editor does. Prettify is an edit of
	// the item's text (EditableText); for the request a held response answers
	// it changes only what is shown (ShownText).
	import { onDestroy } from "svelte";
	import SendToChefButton from "../tools/cyberchef/SendToChefButton.svelte";
	import { httpHighlighting } from "../httpHighlight.js";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { CornerDownRight, Forward, X } from "lucide-svelte";
	import { marasiConfig, paneWrap, prettify } from "../../stores";
	import { hiddenHeadersState } from "../../stores/hiddenHeadersStore.js";
	import { isDirty, parseErrorOf, refusalOf, textOf } from "../../stores/checkpointStore";
	import { focusedSide } from "../focusedSide.js";
	import { prettifyStep } from "../paneToggles.js";
	import PaneToggles from "../components/PaneToggles.svelte";
	import EditableText from "../prettify/EditableText.svelte";
	import ShownText from "../prettify/ShownText.svelte";
	import { createShownText } from "../prettify/shownText.js";
	import { hiddenHeaders } from "../hiddenHeaders.js";
	import { longStrings } from "../longStrings.js";
	import { primaryVariant, statusClass } from "../launchpad/format.js";
	import { interceptedFor, itemTitle, itemURL, offersInterceptResponse, streamedHead } from "./items.js";
	import PaneTabs from "../components/PaneTabs.svelte";
	import MessageEditor from "../messages/MessageEditor.svelte";
	import { sentFormat } from "../messages/streamMessage.js";
	import { payloadFormat } from "../websocket/presentation.js";
	import ResponseModeToggle from "../render/ResponseModeToggle.svelte";
	import ResponseRenderPane from "../render/ResponseRenderPane.svelte";
	import { pairMenu } from "../pairEditorMenu.js";
	import { checkpointMenuFor, pairOfItem } from "./itemMenu.js";
	import { runExtensionAction } from "../extensions/actions.js";
	import { extensionActions } from "../../stores/extensionActionsStore.js";

	export let store;
	/** { item, summary, launch, context } for the selected item. */
	export let entry;
	export let index = 0;
	export let total = 0;
	export let now = Date.now();
	export let onForward = (id, options) => {};
	export let onDrop = (id) => {};
	/** Puts `url`, the item's, on the clipboard. */
	export let onCopyURL = (url) => {};
	const toastStore = getToastStore();
	const modalStore = getModalStore();
	/** "raw" | "render" for held HTTP responses; sticky across held responses. */
	let responseMode = "raw";

	$: state = $store;
	$: item = entry.item;
	$: summary = entry.summary;
	$: request = entry.context?.request;
	$: connection = entry.context?.connection;
	$: text = textOf(state, item.ID);
	$: dirty = isDirty(state, item.ID);
	// Why the edit won't forward: the frontend's parse check, else Marasi's
	// refusal of the last Forward or Drop.
	$: refusal = refusalOf(state, item.ID);
	$: error = parseErrorOf(state, item.ID);
	$: problem = error || refusal?.message || "";
	$: isStream = item.Type === "stream" || item.Type === "trailer";
	$: framing = streamedHead(item, item.text);
	$: primary = primaryVariant($modeCurrent);
	$: theme = editorTheme($modeCurrent);
	$: httpExtensions = httpHighlighting({ mode: $marasiConfig.SyntaxMode });
	$: vimExtensions = $marasiConfig.VimEnabled ? editorVim() : [];
	let paused = false;
	let contextPaused = false;
	const onEditSuspend = (on) => (paused = on);
	$: isWebsocket = item.Type === "websocket";
	$: editExtensions = [
		...(isWebsocket
			? []
			: [
					...httpExtensions,
					...hiddenHeaders({
						enabled: $hiddenHeadersState.enabled,
						matcher: $hiddenHeadersState.matcher,
						editable: true,
					}),
				]),
		...vimExtensions,
		longStrings({
			wrap: $paneWrap[heldSide],
			mode: $marasiConfig.WrapMode,
			onSuspend: onEditSuspend,
		}),
	];
	$: reqEditExtensions = [COMPACT_EDITOR_THEME, ...editExtensions, ...requestFind];
	$: resEditExtensions = [COMPACT_EDITOR_THEME, ...editExtensions, ...responseFind];

	const OPCODES = { 0: "continuation", 1: "text", 2: "binary", 8: "close", 9: "ping", 10: "pong" };
	$: heldLeft = item.Type === "request";
	// The side the held text belongs to: a message's is its direction's.
	$: heldSide = heldLeft || (isWebsocket && item.Direction === "client") || (isStream && item.Direction === "request") ? "request" : "response";
	// A message's body format; undefined for an HTTP item, which says itself.
	$: format = isWebsocket ? payloadFormat(item, text) : isStream ? sentFormat(item.Framing, item.language) : undefined;
	// Whose text it is. A response is held under its request's id.
	$: textId = `held:${item.Type}:${item.ID}`;
	// Narrow mobile screens show one side at a time (PaneTabs): the held one first.
	let narrowPane = "left";
	// By value: `item` counts as changed on every tick of the page's clock.
	$: showHeldPane(item.Type, item.ID);
	let paneItem;
	function showHeldPane(type, id) {
		if (paneItem === type + id) return;
		paneItem = type + id;
		narrowPane = type === "request" ? "left" : "right";
	}
	$: leftLabel = item.Type === "websocket" ? "Connection" : isStream ? "Pair" : "Request";
	$: rightLabel = item.Type === "trailer" ? "Trailers" : item.Type === "websocket" || item.Type === "stream" ? "Message" : "Response";
	const head =
		"flex h-7 flex-none items-center justify-between border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900";
	const heldHead = "!bg-primary-500/10 shadow-[inset_3px_0_0_rgb(var(--color-primary-500))]";
	const chip = "cp-chip ml-1 bg-primary-500 px-1 py-px text-3xs font-bold uppercase text-white";

	const encoder = new TextEncoder();
	$: isHeldResponse = item.Type === "response";
	$: renderingResponse = isHeldResponse && responseMode === "render";
	// Only UTF-8 encode edited response text when Render mode is active; avoids
	// re-encoding multi-MB buffers on every keystroke in Raw mode.
	$: renderBytes = !renderingResponse
		? null
		: dirty
			? encoder.encode(text)
			: (item.rawBytes ?? encoder.encode(text));

	let editor;
	// The held text's own Prettify: an edit, so never the side's shared toggle.
	let heldPrettify = { offered: false, prettified: false, pending: false };
	// The request a held response answers, the one read-only HTTP text here.
	const requestShown = createShownText();
	onDestroy(requestShown.destroy);
	$: if (isHeldResponse && request) requestShown.sync({ id: item.ID, text: request.Raw, on: $prettify.request });
	const nextPrettify = () =>
		prettifyStep({
			focused: focusedSide(),
			editable: "response",
			offered: heldPrettify.offered && !renderingResponse,
			own: heldPrettify.prettified,
			shared: $prettify.request,
		});
	/** Whether `togglePrettify` would do anything. */
	export const prettifyOffered = () => (isHeldResponse ? Object.keys(nextPrettify()).length > 0 : heldPrettify.offered);
	/** Turns Prettify over for the held text, or for the focused pane or both beside the request it answers. */
	export function togglePrettify() {
		if (!isHeldResponse) return editor?.togglePrettify();
		const { own, shared } = nextPrettify();
		if (shared !== undefined) prettify.set("request", shared);
		// Alone, it also ends a running scan, as the button does.
		if (own !== undefined) shared === undefined ? editor.togglePrettify() : editor.setPrettify(own);
	}
	/** Ends the held text's scan: what is forwarded is the text on show, and it stays. */
	export const cancelPrettify = () => editor?.cancelPrettify();
	/** Turns Wrap lines over for the held text's side, or for the focused pane or both beside the request it answers. */
	export const toggleWrap = () => paneWrap.toggle(isHeldResponse ? focusedSide() : heldSide);
	/** Toggles a held HTTP response between Raw HTTP and Rendered preview. */
	export function toggleRender() {
		if (!isHeldResponse) return;
		responseMode = responseMode === "render" ? "raw" : "render";
	}
	/** Focuses the intercepted pane's editor (returning from Render if active). */
	export function focusEditor() {
		if (renderingResponse) {
			responseMode = "raw";
			setTimeout(() => editor?.focus(), 0);
		} else {
			editor?.focus();
		}
	}
	/** Reverts any unsaved edit on the selected held item. */
	export function revert() {
		if (dirty) store.edit(item.ID, item.text);
	}
	const edit = (event) => store.edit(item.ID, event.detail);

	// The item's menu for the editors (pairEditorMenu.js and itemMenu.js).
	function editorMenu() {
		// Kept for the menu's life: another item may take this one's place.
		const pair = pairOfItem(item);
		return {
			items: checkpointMenuFor(item, { blocked: Boolean(error), dirty, url: itemURL(item, text, entry.context ?? {}), extensions: $extensionActions }),
			run: (action) => {
				if (action.type === "forward") onForward(item.ID, action.interceptResponse ? { interceptResponse: true } : undefined);
				else if (action.type === "drop") onDrop(item.ID);
				else if (action.type === "copy-url") onCopyURL(itemURL(item, text, entry.context ?? {}));
				else if (action.type === "revert") revert();
				else if (action.type === "extension") runExtensionAction(action, { ids: [pair] }, { toastStore, modalStore });
			},
			title: itemTitle(summary, request?.Number),
			detail: summary.host || null,
		};
	}
</script>

<div class="cp-item flex h-full min-h-0 flex-col">
	<header class="cp-itembar flex items-center gap-3 border-b border-surface-500/30 bg-surface-50 px-3 py-2 dark:bg-surface-900">
		<div class="min-w-0 flex-1">
			<h2 class="cp-title truncate font-mono text-sm font-bold">{itemTitle(summary, request?.Number)}</h2>
			<p class="cp-meta truncate text-2xs text-dim-60">
				{summary.host || "Unknown host"} · intercepted {interceptedFor(item.InterceptedAt, now) || "now"} ago · item {index + 1} of {total}
				{#if entry.launch} · from Launchpad · {entry.launch}{/if}
			</p>
		</div>
		<div class="cp-actions flex flex-none items-center gap-2">
			<button class="cp-forward btn btn-sm {primary}" disabled={!!error} title="Forward" on:click={() => onForward(item.ID)}>
				<Forward size={14} class="mr-1" />Forward
			</button>
			{#if offersInterceptResponse(item)}
				<button
					class="cp-forward-intercept btn btn-sm {primary}"
					disabled={!!error}
					title="Forward and intercept its response"
					on:click={() => onForward(item.ID, { interceptResponse: true })}
				>
					<span class="btn-content"
						><CornerDownRight size={14} class="mr-1" /><span class="cp-long-label">Forward + intercept response</span
						><span class="cp-short-label">+ Response</span></span
					>
				</button>
			{/if}
			<button class="cp-drop btn btn-sm {primary}" title="Drop" on:click={() => onDrop(item.ID)}>
				<X size={14} class="mr-1" />Drop
			</button>
		</div>
	</header>

	<PaneTabs
		tabs={[
			{ id: "left", label: leftLabel },
			{ id: "right", label: rightLabel },
		]}
		bind:active={narrowPane}
	/>
	{#key item.Type + item.ID}
		<div class="cp-panes grid min-h-0 flex-1 grid-cols-2" use:pairMenu={editorMenu}>
			<!-- Left: the request, or a WebSocket message's connection. -->
			<section class="flex min-h-0 min-w-0 flex-col border-r border-surface-500/30" class:pane-off={narrowPane !== "left"} data-chef-pane data-pane-side={heldLeft || isHeldResponse ? "request" : null}>
				{#if isStream}
					<div class={head}><span class="font-bold">Pair</span></div>
					<dl class="cp-pair grid grid-cols-[6rem_1fr] gap-y-1 p-3 font-mono text-2xs">
						<dt class="text-dim-60">Host</dt>
						<dd class="truncate">{request?.Host ?? "…"}</dd>
						<dt class="text-dim-60">Path</dt>
						<dd class="truncate">{request?.Path ?? "…"}</dd>
						<dt class="text-dim-60">Direction</dt>
						<dd>{item.Direction === "request" ? "Client → server" : "Server → client"}</dd>
						<dt class="text-dim-60">Framing</dt>
						<dd>{item.Framing ?? ""}</dd>
						{#if item.Type === "stream"}
							<dt class="text-dim-60">Flags</dt>
							<dd>{item.Flags ?? "none"}</dd>
							<dt class="text-dim-60">Compressed</dt>
							<dd>{item.Compressed ? item.Metadata?.encoding || "yes" : "no"}</dd>
						{/if}
					</dl>
				{:else if item.Type === "websocket"}
					<div class={head}><span class="font-bold">Connection</span></div>
					<dl class="cp-connection grid grid-cols-[6rem_1fr] gap-y-1 p-3 font-mono text-2xs">
						<dt class="text-dim-60">Host</dt>
						<dd class="truncate">{connection?.Host ?? "…"}</dd>
						<dt class="text-dim-60">Path</dt>
						<dd class="truncate">{connection?.Path ?? "…"}</dd>
						<dt class="text-dim-60">Direction</dt>
						<dd>{item.Direction === "client" ? "Client → server" : "Server → client"}</dd>
						<dt class="text-dim-60">Opcode</dt>
						<dd>{item.Opcode}{OPCODES[item.Opcode] ? ` · ${OPCODES[item.Opcode]}` : ""}</dd>
					</dl>
				{:else}
					<div class="{head} {heldLeft ? heldHead : ''}">
						<span class="font-bold">
							Request
							{#if heldLeft}<span class={chip}>Intercepted</span>{:else}<span class="font-normal text-dim-60">· sent</span>{/if}
							{#if heldLeft && dirty}<span class="ml-1 text-warning-500" title="Edited">●</span>{/if}
						</span>
						<span class="flex items-center gap-3 self-stretch">
							{#if heldLeft || request}
								<PaneToggles
									side="request"
									context="checkpoint"
									prettifiable={heldLeft ? heldPrettify.offered : !$requestShown.chunked}
									prettified={heldLeft ? heldPrettify.prettified : null}
									busy={heldLeft && heldPrettify.pending}
									on:prettify={() => editor.togglePrettify()}
									wrapPaused={heldLeft ? paused : contextPaused}
								/>
							{/if}
							{#if heldLeft || request}<SendToChefButton />{/if}
							{#if heldLeft && dirty}
								<button class="cp-revert btn btn-sm {primary} px-2 py-0 text-2xs" on:click={revert}>Revert</button>
							{/if}
						</span>
					</div>
					{#if heldLeft && framing}
						<div class="cp-streamed-note border-b border-surface-500/30 px-3 py-1 text-2xs text-dim-70">Body arrives as messages · {framing}</div>
					{/if}
					<div class="cp-request min-h-0 flex-1 overflow-auto dark:bg-[#282c34]">
						{#if heldLeft}
							<EditableText
								bind:this={editor}
								bind:status={heldPrettify}
								id={textId}
								readonly={item.editable === false}
								value={text}
								{format}
								on:change={edit}
								class="text-xs"
								{theme}
								extensions={reqEditExtensions}
							/>
						{:else if request}
							<div class="flex h-full flex-col pt-[3px] opacity-80">
								<ShownText
									findKey="checkpoint:request"
									shown={$requestShown}
									onAnyway={requestShown.prettifyAnyway}
									syntaxMode={$marasiConfig.SyntaxMode}
									wrap={$paneWrap.request}
									on:suspend={(event) => (contextPaused = event.detail)}
								/>
							</div>
						{:else}
							<p class="p-4 text-xs text-dim-60">Loading…</p>
						{/if}
					</div>
					{#if heldLeft && problem}
						<div class="cp-parse-error border-t border-surface-500/30 px-3 py-1 text-2xs text-error-500">{problem}</div>
					{/if}
				{/if}
			</section>

			<!-- Right: the response, or the WebSocket message. -->
			<section class="flex min-h-0 min-w-0 flex-col" class:pane-off={narrowPane !== "right"} data-chef-pane data-pane-side={heldLeft ? null : heldSide}>
				{#if item.Type === "request"}
					<div class={head}><span class="font-bold">Response</span></div>
					<p class="p-4 text-xs text-dim-60">Not sent yet</p>
				{:else}
					<div class="{head} {heldHead}">
						<span class="font-bold">
							{rightLabel}
							<span class={chip}>Intercepted</span>
							{#if summary.status}· <span class={statusClass(summary.status)}>{summary.status}</span>{/if}
							{#if dirty}<span class="ml-1 text-warning-500" title="Edited">●</span>{/if}
						</span>
						<span class="flex items-center gap-3 self-stretch">
							{#if isHeldResponse}
								<ResponseModeToggle bind:mode={responseMode} actionId="checkpoint.toggle-render" />
							{/if}
							<PaneToggles
								side={heldSide}
								context="checkpoint"
								prettifiable={heldPrettify.offered}
								prettified={heldPrettify.prettified}
								busy={heldPrettify.pending}
								on:prettify={() => editor.togglePrettify()}
								wrapPaused={paused && !renderingResponse}
								disabled={renderingResponse}
							/>
							{#if item.editable !== false && !renderingResponse}<SendToChefButton />{/if}
							{#if dirty}
								<button class="cp-revert btn btn-sm {primary} px-2 py-0 text-2xs" on:click={revert}>Revert</button>
							{/if}
						</span>
					</div>
					{#if framing}
						<div class="cp-streamed-note border-b border-surface-500/30 px-3 py-1 text-2xs text-dim-70">Body arrives as messages · {framing}</div>
					{:else if item.Type === "stream" && !item.editable}
						<div class="cp-hex-note border-b border-surface-500/30 px-3 py-1 text-2xs text-dim-70">No text form; shown as hex, read-only</div>
					{:else if item.Type === "websocket" && item.editable === false}
						<div class="cp-hex-note border-b border-surface-500/30 px-3 py-1 text-2xs text-dim-70">Binary payload isn't valid UTF-8; shown as hex, read-only</div>
					{/if}
					<div class="cp-response flex min-h-0 flex-1 flex-col {renderingResponse ? 'overflow-hidden' : 'overflow-auto'} dark:bg-[#282c34]">
						{#if isStream}
							<MessageEditor
								bind:this={editor}
								bind:status={heldPrettify}
								id={textId}
								findKey="checkpoint:response"
								wrap={$paneWrap[heldSide]}
								bind:wrapSuspended={paused}
								value={text}
								{format}
								language={item.language ?? null}
								readonly={!item.editable}
								errorAt={refusal}
								on:change={edit}
							/>
						{:else if renderingResponse}
							<ResponseRenderPane
								rawBytes={renderBytes}
								rawText={text}
								statusCode={Number(summary?.status) || 0}
								onShowRaw={() => (responseMode = "raw")}
							/>
						{:else}
							<EditableText
								bind:this={editor}
								bind:status={heldPrettify}
								id={textId}
								readonly={item.editable === false}
								value={text}
								{format}
								on:change={edit}
								class="text-xs"
								{theme}
								extensions={resEditExtensions}
							/>
						{/if}
					</div>
					{#if problem}
						<div class="cp-parse-error border-t border-surface-500/30 px-3 py-1 text-2xs text-error-500">{problem}</div>
					{/if}
				{/if}
			</section>
		</div>
	{/key}
</div>

<style>
	/* A narrow item (a phone, or a wide screen with the item list open beside
	   it) puts its title on its own row above the buttons, and Forward +
	   intercept response becomes "+ Response", so the buttons never squeeze
	   the title. It goes by the item's own width, not the screen's. */
	.cp-item {
		container: cp-item / inline-size;
	}
	:global(.cp-short-label) {
		display: none;
	}
	@container cp-item (max-width: 40rem) {
		.cp-itembar {
			flex-wrap: wrap;
			row-gap: 0.5rem;
		}
		.cp-itembar > :first-child {
			flex-basis: 100%;
		}
		:global(.cp-long-label) {
			display: none;
		}
		:global(.cp-short-label) {
			display: inline;
		}
	}
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* Checkpoint on a narrow mobile screen: Items | Rules is a full-width switch
	   big enough to tap, Forward and Drop share the row in equal widths, and
	   an item's request and response are tabs. */
	@media (max-width: 40rem) {
		:global(html.mobile .cp-actions) {
			flex: 1 1 100%;
			flex-wrap: wrap;
		}
		:global(html.mobile .cp-actions > .btn) {
			flex: 1 1 0;
			height: 2.25rem;
			white-space: nowrap;
		}
		:global(html.mobile .cp-panes) {
			grid-template-columns: minmax(0, 1fr);
		}
		:global(html.mobile .cp-panes > section) {
			border-right-width: 0;
		}
	}
</style>
