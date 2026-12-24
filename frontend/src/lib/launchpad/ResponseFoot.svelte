<script>
	// The foot of the response pane: how the entry was sent, in full however
	// many lines it takes, Use while the draft would go out another way, and
	// the reply as Text or Hex. A long text takes the whole width, with these
	// on a line of their own under it.
	import SegmentedControl from "../components/SegmentedControl.svelte";

	/** howText's line. */
	export let sent;
	/** Takes the entry's settings for the draft, or null while there is nothing to take. */
	export let onUse = null;
	/** Whether there is a reply to read. */
	export let hasReply = false;
	export let hex = false;
	/** (hex) => {} */
	export let onHex = () => {};

	const FORMS = [
		{ value: false, label: "Text" },
		{ value: true, label: "Hex" },
	];
</script>

<div
	class="lp-response-foot flex min-h-[1.75rem] flex-none flex-wrap items-center gap-x-3 gap-y-1 border-t border-surface-500/30 bg-surface-50 px-3 py-1 text-2xs leading-4 dark:bg-surface-900"
>
	<span class="lp-sent min-w-0 flex-auto select-text break-words font-mono text-dim-70" title="How this entry was sent">{sent}</span>
	{#if onUse || hasReply}<span class="ml-auto flex flex-none items-center gap-3">
		{#if onUse}
			<button type="button" class="lp-use relative flex-none font-semibold text-primary-500 hover:underline" title="Send the draft as this entry was sent" on:click={onUse}>Use</button>
		{/if}
		{#if hasReply}<SegmentedControl label="Read the reply as" options={FORMS} value={hex} onPick={onHex} />{/if}
	</span>{/if}
</div>

<style>
	/* On a phone a tap around Use counts too, without the foot growing. */
	@media (max-width: 40rem) {
		:global(html.mobile .lp-response-foot .lp-use)::after {
			content: "";
			position: absolute;
			inset: -0.75rem -0.5rem;
		}
	}
</style>
