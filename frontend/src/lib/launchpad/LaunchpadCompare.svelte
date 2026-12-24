<script>
	// Compare mode for the open launchpad: the picking banner, the A/B chip
	// strip with swap and length summary, and a read-only CodeMirror
	// MergeView of A against B, both prettified or neither (shownPair.js), or
	// of their exact bytes as Raw or Hex (exactText.js). The diff is made in a worker (lineDiff.js). Rules live in compare.js;
	// this only renders.
	import { onDestroy } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Change, MergeView } from "@codemirror/merge";
	import { foldGutter, foldKeymap } from "@codemirror/language";
	import { httpHighlighting, isShortBody } from "../httpHighlight.js";
	import { EditorState } from "@codemirror/state";
	import { EditorView, keymap } from "@codemirror/view";
	import { oneDark } from "@codemirror/theme-one-dark";
	import { githubLight } from "@uiw/codemirror-theme-github";
	import { ArrowLeftRight, GitCompare } from "lucide-svelte";
	import { launchOf } from "../../stores/launchpadStore";
	import { marasiConfig, paneWrap, prettify } from "../../stores";
	import PaneToggles from "../components/PaneToggles.svelte";
	import SegmentedControl from "../components/SegmentedControl.svelte";
	import PrettifySkeleton from "../prettify/PrettifySkeleton.svelte";
	import PrettifyTooLarge from "../prettify/PrettifyTooLarge.svelte";
	import { createShownPair } from "../prettify/shownPair.js";
	import { hiddenHeadersState } from "../../stores/hiddenHeadersStore.js";
	import { hiddenHeaders } from "../hiddenHeaders.js";
	import { compactGutters } from "../editorTheme.js";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";
	import { wrapsLines } from "../lineWrap.js";
	import { changedLineCount, closerForm, COMPARE_SIDES, compareView, lengthSummary } from "./compare.js";
	import { diffInWorker } from "./diffInWorker.js";
	import { entryLabel, entryMethodText, entryStatusText, primaryVariant, statusClass } from "./format.js";
	import { shortParses } from "../shortParses.js";
	import { createExactPair } from "./exactText.js";
	import { hexColumns } from "./hexColumns.js";
	import { phoneWidth } from "../platform.js";

	export let store;

	let tab = "response";
	/** Flips the diff between the Request and Response tabs. */
	export function toggleTab() {
		tab = tab === "response" ? "request" : "response";
	}
	/** Whether Prettify can change what shows: never Raw or Hex. */
	export const prettifyOffered = () => form === "http";
	/** Turns Prettify over for the side on show. */
	export const togglePrettify = () => prettifyOffered() && prettify.toggle(tab);
	/** Turns Wrap lines over for the side on show. */
	export const toggleWrap = () => paneWrap.toggle(tab);

	const TABS = [
		{ value: "request", label: "Request" },
		{ value: "response", label: "Response" },
	];
	const FORMS = [
		{ value: "http", label: "HTTP", title: "As the panes show them" },
		{ value: "raw", label: "Raw", title: "Every byte, with line endings and control characters spelled out" },
		{ value: "hex", label: "Hex", title: "Every byte in hex" },
	];

	$: state = $store;
	$: view = compareView(state);
	// Each compare opens on the Response tab.
	$: if (!view) tab = "response";
	$: primary = primaryVariant($modeCurrent);
	$: leftDetails = view?.left && state.detailsById[view.left.entry.ID];
	$: rightDetails = view?.right && state.detailsById[view.right.entry.ID];
	$: part = tab === "response" ? "Response" : "Request";
	$: form = view?.form ?? "http";
	$: lengths = lengthSummary(leftDetails, rightDetails, tab, form);
	$: loading = !leftDetails || !rightDetails;
	$: note = loading
		? "Loading…"
		: tab === "response" && (!leftDetails.Response || !rightDetails.Response)
			? "One side has no response yet."
			: "";

	$: perRow = $phoneWidth ? 8 : 16;
	const readExact = createExactPair();
	$: exact = view?.comparing ? readExact(leftDetails?.[part], rightDetails?.[part], form, perRow) : null;

	const shown = createShownPair({ compare: diffInWorker });
	onDestroy(shown.destroy);
	$: if (view?.comparing && !loading) {
		shown.sync({
			id: `${view.left.entry.ID} ${view.right.entry.ID} ${part} ${form}`,
			a: exact?.a ?? leftDetails[part]?.Raw,
			b: exact?.b ?? rightDetails[part]?.Raw,
			on: form === "http" && $prettify[tab],
		});
	}
	$: shows = !loading && $shown.a !== null;
	$: wraps =
		shows &&
		wrapsLines($shown.a.text, $paneWrap[tab], $marasiConfig.WrapMode) &&
		wrapsLines($shown.b.text, $paneWrap[tab], $marasiConfig.WrapMode);
	$: merge = shows && {
		a: $shown.a,
		b: $shown.b,
		diff: $shown.diff,
		light: $modeCurrent,
		wrap: wraps,
		syntaxMode: $marasiConfig.SyntaxMode,
		hiddenHeaders: form === "http" ? $hiddenHeadersState : NONE_HIDDEN,
		form,
		perRow,
	};

	const NONE_HIDDEN = { enabled: false, matcher: null };

	let changes = 0;
	let approximate = false;
	$: closer = shows ? closerForm(form, changes, exact) : null;

	// Builds the MergeView into `node`, and rebuilds it whenever the texts on
	// show, the theme, wrapping, syntax mode, hidden headers or form change;
	// destroyed with the node.
	const MERGE_KEYS = ["a", "b", "light", "wrap", "syntaxMode", "hiddenHeaders", "form"];
	function mergeView(node, config) {
		let current;
		let editor;
		const build = (next) => {
			editor?.destroy();
			current = next;
			const hiding = hiddenHeaders({
				enabled: next.hiddenHeaders.enabled,
				matcher: next.hiddenHeaders.matcher,
				editable: false,
			});
			const side = ({ doc, bodyLength }) => {
				const highlighting = next.form === "hex" ? [] : httpHighlighting({ mode: next.syntaxMode, shortBody: isShortBody(bodyLength) });
				return {
					doc,
					extensions: [
						EditorState.readOnly.of(true),
						EditorView.editable.of(false),
						next.light ? githubLight : oneDark,
						compactGutters,
						...highlighting,
						shortParses,
						...hiding,
						next.form === "hex" ? hexColumns(next.perRow) : [],
					// At the Hex view's own size, a row of 8 fits half a phone.
					next.form === "hex" && next.perRow === 8 ? COMPACT_EDITOR_THEME : [],
						...(highlighting.length ? [foldGutter(), keymap.of(foldKeymap)] : []),
						next.wrap ? EditorView.lineWrapping : [],
					],
				};
			};
			editor = new MergeView({
				parent: node,
				a: side(next.a),
				b: side(next.b),
				// Folding thousands of short runs holds the UI thread, and hides little.
				...(!next.diff?.coarse && { collapseUnchanged: { margin: 3, minSize: 4 } }),
				// Left out, MergeView makes its own diff.
				...(next.diff && { diffConfig: { override: () => next.diff.changes.map((c) => new Change(c.fromA, c.toA, c.fromB, c.toB)) } }),
			});
			changes = next.diff?.changedLines ?? changedLineCount(editor.chunks, editor.a.state.doc.toString(), editor.b.state.doc.toString());
			approximate = next.diff ? !next.diff.precise : editor.chunks.some((chunk) => !chunk.precise);
		};
		build(config);
		return {
			update(next) {
				if (MERGE_KEYS.some((key) => next[key] !== current[key])) build(next);
			},
			destroy: () => editor?.destroy(),
		};
	}

	$: height = $phoneWidth ? "h-9" : "h-8";
	$: segments = $phoneWidth ? "wide" : "toolbar";

	const chips = (v) => [
		["left", COMPARE_SIDES.left.label, v.left, "variant-filled-tertiary"],
		["right", COMPARE_SIDES.right.label, v.right, primary],
	];
</script>

{#if view}
	{#if view.picking}
		<div
			class="lp-compare-banner flex flex-wrap items-center gap-3 border-b border-l-4 border-surface-500/30 border-l-primary-500 bg-surface-100 px-3 py-2 text-xs dark:bg-surface-800"
		>
			<GitCompare size={14} />
			{#if view.picking === "right" && !view.right}
				<span>
					Comparing <span class="variant-filled-tertiary px-1.5 font-mono">A #{view.left?.number}</span>
					with… <b>click any entry in the sidebar</b>
				</span>
				{#if view.quickPicks.length}<span class="opacity-60">or</span>{/if}
				{#each view.quickPicks as pick}
					<button class="btn btn-sm {primary} py-0.5" on:click={() => store.setCompareSide("right", pick.id)}
						>{pick.label}</button
					>
				{/each}
			{:else}
				<span><b>Click an entry in the sidebar</b> to use as the new {COMPARE_SIDES[view.picking].label}.</span>
			{/if}
			<span class="ml-auto opacity-60">Esc to cancel</span>
		</div>
	{/if}

	{#if view.comparing}
		<!-- Every control has the same height: 2rem, and 2.25rem on a phone, as its header's.
		     Only a phone's A and B are taller: the method and label take a second line, in full,
		     which scrolls once it is very long, so the diff keeps its room. -->
		<div class="lp-compare-strip flex flex-wrap items-center gap-2 border-b border-surface-500/30 bg-surface-100 px-3 py-2 text-xs dark:bg-surface-800">
			<div class={$phoneWidth ? "flex w-full gap-2" : "contents"}>
				{#each chips(view) as [side, letter, item, chipClass], i}
					{#if i === 1}
						<button
							class="btn btn-sm variant-soft {$phoneWidth ? '' : height} flex-none px-2 py-0"
							title="Swap A and B"
							aria-label="Swap A and B"
							on:click={store.swapCompare}
						>
							<ArrowLeftRight size={14} />
						</button>
					{/if}
					<button
						class="lp-chip flex min-w-0 items-center border px-2 font-mono transition-colors {view.picking === side
							? 'border-primary-500 bg-primary-500/10'
							: 'border-surface-500/30 hover:border-primary-500'} {$phoneWidth
							? 'flex-1 flex-wrap content-start gap-x-2 gap-y-1 py-1.5'
							: `${height} gap-2`}"
						title="Click, then pick another entry for {letter}"
						aria-pressed={view.picking === side}
						data-side={side}
						on:click={() => store.pickCompareSide(view.picking === side ? null : side)}
					>
						<span class="{chipClass} px-1.5 text-2xs font-bold">{letter}</span>
						<span>#{item.number}</span>
						<span
							class="opacity-60 {$phoneWidth
								? 'order-last max-h-24 w-full overflow-y-auto text-left [overflow-wrap:anywhere]'
								: 'truncate'}">{entryMethodText(item.entry)} {entryLabel(item.entry)}</span>
						<span class="{statusClass(item.entry.StatusCode)} {$phoneWidth ? 'ml-auto' : ''}">{entryStatusText(item.entry, launchOf(state, item.entry.ID))}</span>
					</button>
				{/each}
			</div>
			<span class="lp-length whitespace-nowrap {$phoneWidth ? '' : 'ml-2'}">
				Length {lengths.left ?? "…"} → {lengths.right ?? "…"}
				{#if lengths.delta !== null}
					<span class={lengths.delta === 0 ? "opacity-50" : lengths.delta > 0 ? "text-success-500" : "text-error-500"}>
						({lengths.delta > 0 ? "+" : ""}{lengths.delta})
					</span>
				{/if}
			</span>
			{#if shows}
				{#if closer}
					<button
						class="lp-bytes-differ whitespace-nowrap text-warning-800 hover:underline dark:text-warning-500"
						title="They read the same, but their bytes differ. Show them"
						on:click={() => store.setCompareForm(closer)}>· bytes differ</button
					>
				{:else}
					<span class="whitespace-nowrap opacity-60">· {changes} changed {changes === 1 ? "line" : "lines"}</span>
				{/if}
				{#if exact?.cut}<span class="whitespace-nowrap opacity-60">· first 256 KB</span>{/if}
			{/if}
			<div class={$phoneWidth ? "contents" : "ml-auto flex gap-2"}>
				<!-- The pane toggles come last, and on a phone end the lengths' row.
				     They keep the room of both, so the switches stay put when Prettify goes. -->
				<div class="flex w-[calc(3.5rem+2px)] flex-none justify-end {$phoneWidth ? 'ml-auto' : 'order-last'}" data-pane-side={tab}>
					<div class="lp-compare-toggles flex {height} border border-surface-300-600-token bg-surface-50 dark:bg-surface-900">
						<PaneToggles side={tab} context="launchpad" prettifiable={form === "http" && !$shown.chunked} wrapPaused={shows && $paneWrap[tab] && !wraps} />
					</div>
				</div>
				<SegmentedControl label="Compare the" size={segments} options={TABS} value={tab} onPick={(name) => (tab = name)} />
				{#if view.offersForms}
					<SegmentedControl label="Compare as" size={segments} options={FORMS} value={form} onPick={store.setCompareForm} />
				{/if}
			</div>
		</div>
		{#if shows && approximate}
			<p class="border-b border-surface-500/30 bg-warning-500/10 px-3 py-1 text-xs">
				These bodies differ too much to align line by line.
			</p>
		{/if}
		{#if $shown.tooLarge && !loading}<PrettifyTooLarge size={$shown.tooLarge} onAnyway={shown.prettifyAnyway} />{/if}
		<div class="lp-diff lp-scroll min-h-0 flex-1 overflow-auto text-xs dark:bg-[#282c34]" data-pane-side={tab}>
			{#if note}<p class="p-4 font-sans text-sm opacity-60">{note}</p>{/if}
			{#if merge}
				<div use:mergeView={merge} />
			{:else if !loading && $shown.skeleton}
				<div class="grid h-full grid-cols-2"><PrettifySkeleton /><PrettifySkeleton /></div>
			{/if}
		</div>
	{/if}
{/if}
