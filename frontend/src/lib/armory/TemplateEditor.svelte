<script context="module">
	import { autocompletion } from "@codemirror/autocomplete";
	import { armoryCompletionSource } from "../autocomplete/armory";
	import { findMemory } from "../editorFindMemory.js";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";

	const armoryCompletion = autocompletion({ override: [armoryCompletionSource] });
	const armoryFind = findMemory("armory:template");
</script>

<script>
	// The raw request template, with Armory's placeholder completion and
	// content-aware Mark split-button ribbon, under a bar with its Prettify
	// and Wrap lines. Fills its container; the parent sets the height.
	import { EditorView } from "@codemirror/view";
	import PaneToggles from "../components/PaneToggles.svelte";
	import EditableText from "../prettify/EditableText.svelte";
	import { compactTemplate, prettifyTemplate, templateOffer } from "../prettify/client.js";
	import { httpHighlighting } from "../httpHighlight.js";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { templateBody } from "./templateBody.js";
	import { isMessageFraming } from "../httpHighlight/framedBodyParser.js";
	import { docOffsetOf } from "../prettify/lineEndings.js";
	import { templateLengthFollows } from "../prettify/templateLengthFollows.js";
	import {
		armoryMarkerWrap,
		armoryPreviewHighlight,
		mapRangesToDoc,
		setPreviewHighlights,
	} from "./templateEditor.js";
	import {
		analyzeTemplate,
		buildAddChanges,
		buildClearChanges,
		buildToggleChanges,
	} from "./templateParameters.js";
	import ParameterMarkBar from "./ParameterMarkBar.svelte";
	import { longStrings } from "../longStrings.js";
	import { marasiConfig, paneWrap } from "../../stores";

	/** The template's ID. */
	export let id;
	export let value = "";
	export let framing = "";
	/** The menu context whose keys the buttons' tooltips name. */
	export let context = "armory.page";
	/** Optional precomputed `analyzeTemplate(value, framing)` shared by parent panes. */
	export let analysis = null;
	/** External highlight preview spans (`{ from, to, kind?: "add" | "focus" }[]` in raw offsets). */
	export let highlightRanges = [];
	/** Optional phone bottom-sheet handler for the Mark ribbon's `▾` triggers. */
	export let onOpenMarkGroup = null;
	/** Optional active group id when an external bottom sheet is open. */
	export let activeMarkGroupId = null;

	let editor;
	let status = { offered: false, prettified: false, pending: false };
	let wrapPaused = false;
	let ribbonHighlights = [];
	let revealedHighlights = [];
	let hadHighlights = false;
	const onSuspend = (suspended) => (wrapPaused = suspended);

	/** What the Prettify button does. */
	export const togglePrettify = () => editor.togglePrettify();
	/** Whether the Prettify button shows. */
	export const prettifyOffered = () => status.offered;
	/** Ends a scan: what is saved or run is the text on show, and it stays. */
	export const cancelPrettify = () => editor.cancelPrettify();
	/** Applies raw-offset change specs as one undoable edit keeping Content-Length synced. */
	export const applyChanges = (changes) => editor?.applyChanges(changes);
	/** Scrolls the editor to `[from, to]` (raw offsets) and focuses a preview highlight on it. */
	export const revealRange = (from, to) => {
		if (!editor) return;
		const docFrom = docOffsetOf(value, from);
		revealedHighlights = [{ from, to, kind: "focus" }];
		hadHighlights = true;
		editor.dispatchEffects([
			EditorView.scrollIntoView(docFrom, { y: "center" }),
			setPreviewHighlights.of(mapRangesToDoc(value, revealedHighlights)),
		]);
	};
	export const focus = () => editor.focus();

	$: id, ((revealedHighlights = []), (ribbonHighlights = []), (hadHighlights = false));
	$: resolvedAnalysis = analysis ?? analyzeTemplate(value, framing);
	$: bodyOf = (text) => templateBody(text, framing);
	// Marasi works out the length of a body of messages itself.
	const followLength = (follows) =>
		templateLengthFollows(() => follows() && !isMessageFraming(framing), (text) => templateBody(text, framing));

	$: if (highlightRanges.length > 0 || ribbonHighlights.length > 0) {
		revealedHighlights = [];
	}
	$: effectiveHighlights =
		ribbonHighlights.length > 0
			? ribbonHighlights
			: highlightRanges.length > 0
				? highlightRanges
				: revealedHighlights;
	$: if (editor && (effectiveHighlights.length > 0 || hadHighlights)) {
		hadHighlights = effectiveHighlights.length > 0;
		editor.dispatchEffects(setPreviewHighlights.of(mapRangesToDoc(value, effectiveHighlights)));
	}

	function handleAdd(params) {
		revealedHighlights = [];
		applyChanges(buildAddChanges(value, params));
	}

	function handleToggle(param) {
		revealedHighlights = [];
		applyChanges(buildToggleChanges(value, param));
	}

	function handleClear() {
		revealedHighlights = [];
		applyChanges(buildClearChanges(value));
	}

	$: theme = editorTheme($modeCurrent);
	$: extensions = [
		COMPACT_EDITOR_THEME,
		...httpHighlighting({ mode: $marasiConfig.SyntaxMode, armory: true, framing }),
		...($marasiConfig.VimEnabled ? editorVim() : []),
		armoryMarkerWrap,
		armoryPreviewHighlight,
		armoryCompletion,
		longStrings({ wrap: $paneWrap.request, mode: $marasiConfig.WrapMode, onSuspend }),
		...armoryFind,
	];
</script>

<div class="flex h-full min-h-0 flex-col" data-pane-side="template">
	<div class="flex h-7 flex-none items-center justify-between gap-2 border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900">
		<div class="flex min-w-0 items-center gap-1.5">
			<span class="font-bold">Request</span>
			{#if resolvedAnalysis.bodyFormat}
				<span class="flex-none whitespace-nowrap border border-surface-500/25 bg-surface-100 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide dark:bg-surface-800">
					{resolvedAnalysis.bodyFormat}
				</span>
			{/if}
			{#if resolvedAnalysis.positions.length > 0}
				<span class="flex-none whitespace-nowrap bg-amber-500/20 px-1.5 py-0.5 font-mono text-2xs font-semibold tabular-nums text-amber-700 dark:text-amber-300">
					{resolvedAnalysis.positions.length} pos
				</span>
			{/if}
		</div>
		<div class="flex items-center gap-1.5">
			<slot name="bar-actions" />
			<PaneToggles
				side="request"
				{context}
				prettifiable={status.offered}
				prettified={status.prettified}
				busy={status.pending}
				on:prettify={togglePrettify}
				{wrapPaused}
			/>
		</div>
	</div>
	<ParameterMarkBar
		analysis={resolvedAnalysis}
		onAdd={handleAdd}
		onToggle={handleToggle}
		onClear={handleClear}
		onHover={(ranges) => (ribbonHighlights = ranges)}
		onOpenGroup={onOpenMarkGroup}
		activeGroupId={activeMarkGroupId}
	/>
	<div class="armory-editor flex min-h-0 flex-1 flex-col overflow-hidden dark:bg-[#282c34]">
		<EditableText
			bind:this={editor}
			bind:status
			id="armory:{id}"
			{value}
			{bodyOf}
			{followLength}
			prettify={prettifyTemplate}
			compact={compactTemplate}
			offer={templateOffer}
			on:change={(event) => {
				revealedHighlights = [];
				value = event.detail;
			}}
			class="min-h-0 flex-1 text-xs"
			{theme}
			{extensions}
		/>
	</div>
</div>

<style>
	.armory-editor :global(.cm-editor) {
		height: 100%;
	}
</style>
