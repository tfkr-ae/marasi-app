<script>
	// The Prettify and Wrap lines buttons in the header of a request or
	// response pane, filling the header's height. They set that side's shared
	// toggles (paneToggles.js). A pane whose Prettify is its own passes
	// `prettified`, and gets a `prettify` event with the value asked for.
	import { createEventDispatcher } from "svelte";
	import { Sparkles, WrapText } from "lucide-svelte";
	import { paneWrap, prettify } from "../../stores";
	import { menuDispatcher } from "../keybindings/app.js";
	import { PRETTIFY_HIDES, shortcutTooltip } from "../ledger/drawerPresentation.js";
	import { WRAP_SUSPENDED } from "../lineWrap.js";

	/** "request" or "response". */
	export let side;
	/** The catalog context whose toggle-prettify and toggle-word-wrap keys the tooltips name. */
	export let context;
	/** Whether the pane's own text is prettified; null for one that follows the shared toggle. */
	export let prettified = null;
	/** Whether the pane's own text is being prettified. */
	export let busy = false;
	/** The lane's colour when Prettify hides the Ledger query's match here, else null. */
	export let prettifyHides = null;
	/** Whether Prettify can change this pane's text; without it only Wrap lines shows. */
	export let prettifiable = true;
	/** Whether wrapping is on but a line here is too long to wrap. */
	export let wrapPaused = false;
	/** For a pane that shows no text, as in Render. */
	export let disabled = false;

	const dispatch = createEventDispatcher();

	$: prettifyOn = prettified ?? $prettify[side];
	$: wrapOn = $paneWrap[side];
	$: prettifyTitle = shortcutTooltip("Prettify", `${context}.toggle-prettify`, $menuDispatcher);
	$: wrapTitle = shortcutTooltip("Wrap lines", `${context}.toggle-word-wrap`, $menuDispatcher);

	function togglePrettify() {
		if (prettified === null) prettify.toggle(side);
		else dispatch("prettify", !prettified);
	}

	const button =
		"relative inline-flex h-full w-7 flex-none items-center justify-center hover:bg-primary-500/10 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent";
	const tone = (on) => (on ? "text-primary-500" : "opacity-60 hover:opacity-100");
	const dot = "absolute right-1 top-0.5 h-1.5 w-1.5 rounded-full";
</script>

<div class="pane-toggles flex flex-none items-stretch self-stretch">
	{#if prettifiable}<button
		type="button"
		class="{button} {tone(prettifyOn)}"
		aria-busy={busy}
		style={prettifyHides ? `background: color-mix(in srgb, ${prettifyHides} 22%, transparent)` : null}
		{disabled}
		title={prettifyHides ? `${prettifyTitle}. ${PRETTIFY_HIDES}` : prettifyTitle}
		aria-label="Prettify {side}"
		aria-pressed={prettifyOn}
		data-testid="pane-prettify-{side}"
		on:click={togglePrettify}
	>
		<Sparkles size={12} class={busy ? "animate-pulse" : ""} />
		{#if prettifyHides}<span class="ledger-drawer-prettify-hides {dot}" style="background: {prettifyHides}"></span>{/if}
	</button>{/if}
	<button
		type="button"
		class="{button} {tone(wrapOn)}"
		{disabled}
		title={wrapPaused ? `${wrapTitle}. ${WRAP_SUSPENDED}` : wrapTitle}
		aria-label="Wrap {side} lines"
		aria-pressed={wrapOn}
		data-testid="pane-wrap-{side}"
		on:click={() => paneWrap.toggle(side)}
	>
		<WrapText size={12} />
		{#if wrapPaused}<span class="pane-wrap-suspended {dot} bg-warning-500"></span>{/if}
	</button>
</div>
