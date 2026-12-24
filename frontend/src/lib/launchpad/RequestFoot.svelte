<script>
	// The foot of the request pane while the draft is Raw or Hex: how many
	// bytes a launch sends, or why it can't, a Content-Length that doesn't
	// match them, how long to read the reply, and in Raw whether line endings
	// show. A pane too narrow for all of it
	// gets a second line rather than cut text.
	import { decodeBase64Bytes, encodeUtf8 } from "../service/bytes.js";
	import SendField from "./SendField.svelte";
	import { lengthGap, readTime } from "./sending.js";

	/** The draft's text. */
	export let raw;
	/** The draft's `hex` (draftHex.js) while Hex is open: its bytes in place of the text's. */
	export let hex = null;
	/** Why the hex can't be sent. */
	export let problem = "";
	/** The read time as typed, or null where another pane has it. */
	export let wait = null;
	/** (ms as text) => {} */
	export let onWait = () => {};
	export let showEndings = true;

	$: bytes = hex ? (decodeBase64Bytes(hex.base64) ?? new Uint8Array()) : encodeUtf8(raw);
	$: gap = lengthGap(bytes);

	function typeWait(text) {
		const ms = readTime(text);
		onWait(ms);
		return ms;
	}
</script>

<div
	class="lp-request-foot flex min-h-[1.75rem] flex-none flex-wrap items-center gap-x-3 whitespace-nowrap border-t border-surface-500/30 bg-surface-50 px-3 text-2xs dark:bg-surface-900"
>
	{#if problem}
		<span class="lp-hex-problem text-error-500" role="status">{problem}</span>
	{:else}
		<span class="lp-byte-count tabular-nums">{bytes.length} B</span>
	{/if}
	{#if hex?.base64 && !hex.isText}
		<span class="lp-not-text text-dim-70" title="Some of these bytes aren't UTF-8 text, so HTTP and Raw can't show them">Not text</span>
	{/if}
	{#if gap}
		<span
			class="lp-length-gap text-warning-800 dark:text-warning-500"
			title="Content-Length says {gap.declared}, the body is {gap.actual} bytes. Sent as written.">Length {gap.declared} ≠ {gap.actual}</span
		>
	{/if}
	<span class="ml-auto flex h-[1.6875rem] flex-none items-center gap-3">
		{#if wait !== null}
			<span class="flex items-center gap-1.5 text-dim-70" title="How long to read the reply. Empty reads until it settles, 0 only writes.">
				<span>Read</span>
				<SendField
					class="h-5 w-14 border border-surface-300-600-token bg-transparent px-1 py-0 text-right !text-2xs focus:ring-0"
					label="Read the reply for, in ms"
					placeholder="auto"
					inputmode="numeric"
					value={wait}
					onInput={typeWait}
				/>
				<span>ms</span>
			</span>
		{/if}
		{#if !hex}
			<button
				type="button"
				class="lp-endings-toggle self-stretch px-1 font-mono {showEndings ? 'text-primary-500' : 'opacity-50 hover:opacity-100'}"
				aria-label="Show line endings"
				aria-pressed={showEndings}
				title="Show line endings. Click one to change it."
				on:click={() => (showEndings = !showEndings)}>\r\n</button
			>
		{/if}
	</span>
</div>
