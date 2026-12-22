<script>
	// Compare mode for the open launchpad: the picking banner, the A/B chip
	// strip with swap and length summary, and a read-only CodeMirror
	// MergeView of A against B, both prettified or neither (shownPair.js).
	// The diff is made in a worker (lineDiff.js). Rules live in compare.js;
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
	import { marasiConfig, paneWrap, prettify } from "../../stores";
	import PaneToggles from "../components/PaneToggles.svelte";
	import PrettifySkeleton from "../prettify/PrettifySkeleton.svelte";
	import PrettifyTooLarge from "../prettify/PrettifyTooLarge.svelte";
	import { createShownPair } from "../prettify/shownPair.js";
	import { hiddenHeadersState } from "../../stores/hiddenHeadersStore.js";
	import { hiddenHeaders } from "../hiddenHeaders.js";
	import { compactGutters } from "../editorTheme.js";
	import { wrapsLines } from "../lineWrap.js";
	import { changedLineCount, COMPARE_SIDES, compareView, lengthSummary } from "./compare.js";
	import { diffInWorker } from "./diffInWorker.js";
	import { primaryVariant, statusClass } from "./format.js";
	import { shortParses } from "../shortParses.js";

	export let store;

	let tab = "response";
	/** Flips the diff between the Request and Response tabs. */
	export function toggleTab() {
		tab = tab === "response" ? "request" : "response";
	}
	/** Turns Prettify over for the side on show. */
	export const togglePrettify = () => prettify.toggle(tab);
	/** Turns Wrap lines over for the side on show. */
	export const toggleWrap = () => paneWrap.toggle(tab);

	$: state = $store;
	$: view = compareView(state);
	// Each compare opens on the Response tab.
	$: if (!view) tab = "response";
	$: primary = primaryVariant($modeCurrent);
	$: leftDetails = view?.left && state.detailsById[view.left.entry.ID];
	$: rightDetails = view?.right && state.detailsById[view.right.entry.ID];
	$: part = tab === "response" ? "Response" : "Request";
	$: lengths = lengthSummary(leftDetails, rightDetails, tab);
	$: loading = !leftDetails || !rightDetails;
	$: note = loading
		? "Loading…"
		: tab === "response" && (!leftDetails.Response || !rightDetails.Response)
			? "One side has no response yet."
			: "";

	const shown = createShownPair({ compare: diffInWorker });
	onDestroy(shown.destroy);
	$: if (view?.comparing && !loading) {
		shown.sync({
			id: `${view.left.entry.ID} ${view.right.entry.ID} ${part}`,
			a: leftDetails[part]?.Raw,
			b: rightDetails[part]?.Raw,
			on: $prettify[tab],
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
		hiddenHeaders: $hiddenHeadersState,
	};

	let changes = 0;
	let approximate = false;

	// Past this many changes the unchanged lines between them stay: folding
	// thousands of short runs holds the UI thread, and hides little.
	const FOLD_LIMIT = 2000;

	// Builds the MergeView into `node`, and rebuilds it whenever the texts on
	// show, the theme, wrapping, syntax mode or hidden headers change;
	// destroyed with the node.
	const MERGE_KEYS = ["a", "b", "light", "wrap", "syntaxMode", "hiddenHeaders"];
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
				const highlighting = httpHighlighting({ mode: next.syntaxMode, shortBody: isShortBody(bodyLength) });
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
						...(highlighting.length ? [foldGutter(), keymap.of(foldKeymap)] : []),
						next.wrap ? EditorView.lineWrapping : [],
					],
				};
			};
			editor = new MergeView({
				parent: node,
				a: side(next.a),
				b: side(next.b),
				...(!(next.diff?.changes.length > FOLD_LIMIT) && { collapseUnchanged: { margin: 3, minSize: 4 } }),
				// Left out, MergeView makes its own diff.
				...(next.diff && { diffConfig: { override: () => next.diff.changes.map((c) => new Change(c.fromA, c.toA, c.fromB, c.toB)) } }),
			});
			changes = changedLineCount(editor.chunks, editor.a.state.doc.toString(), editor.b.state.doc.toString());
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
		<div class="lp-compare-strip flex flex-wrap items-center gap-2 border-b border-surface-500/30 bg-surface-100 px-3 py-2 text-xs dark:bg-surface-800">
			{#each chips(view) as [side, letter, item, chipClass], i}
				{#if i === 1}
					<button
						class="btn btn-sm variant-soft self-stretch px-2"
						title="Swap A and B"
						aria-label="Swap A and B"
						on:click={store.swapCompare}
					>
						<ArrowLeftRight size={14} />
					</button>
				{/if}
				<button
					class="lp-chip flex min-w-0 items-center gap-2 border px-2 py-1 font-mono transition-colors {view.picking === side
						? 'border-primary-500 bg-primary-500/10'
						: 'border-surface-500/30 hover:border-primary-500'}"
					title="Click, then pick another entry for {letter}"
					aria-pressed={view.picking === side}
					data-side={side}
					on:click={() => store.pickCompareSide(view.picking === side ? null : side)}
				>
					<span class="{chipClass} px-1.5 text-2xs font-bold">{letter}</span>
					<span>#{item.number}</span>
					<span class="truncate opacity-60">{item.entry.Method} {item.entry.Path}</span>
					<span class={statusClass(item.entry.StatusCode)}>{item.entry.StatusCode || "…"}</span>
				</button>
			{/each}
			<span class="lp-length ml-2 whitespace-nowrap">
				Length {lengths.left ?? "…"} → {lengths.right ?? "…"}
				{#if lengths.delta !== null}
					<span class={lengths.delta === 0 ? "opacity-50" : lengths.delta > 0 ? "text-success-500" : "text-error-500"}>
						({lengths.delta > 0 ? "+" : ""}{lengths.delta})
					</span>
				{/if}
			</span>
			{#if shows}
				<span class="whitespace-nowrap opacity-60">· {changes} changed {changes === 1 ? "line" : "lines"}</span>
			{/if}
			<div class="ml-auto flex" data-pane-side={tab}>
				<PaneToggles side={tab} context="launchpad" wrapPaused={shows && $paneWrap[tab] && !wraps} />
			</div>
			<div class="flex">
				{#each ["request", "response"] as name}
					<button
						class="btn btn-sm capitalize {tab === name ? primary : 'variant-soft'}"
						aria-pressed={tab === name}
						on:click={() => (tab = name)}>{name}</button
					>
				{/each}
			</div>
		</div>
		{#if shows && approximate}
			<p class="border-b border-surface-500/30 bg-warning-500/10 px-3 py-1 text-xs">
				These bodies differ too much to align line by line; the differing middle is shown as one block.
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
