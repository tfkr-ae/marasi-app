<script>
	// The Target strip: where the open launchpad's launches go, on one line
	// under the header, in the style of Compass's Test strip. It shows while
	// Advanced is on, except at phone width, where TargetPane.svelte holds
	// the same settings. TLS is the header's HTTPS switch. A problem takes
	// the free room at the right, so nothing moves.
	import { Crosshair, X } from "lucide-svelte";
	import SendField from "./SendField.svelte";
	import { hostOf } from "./sending.js";

	export let store;
	export let launchpadId;
	export let draft;
	/** sendOf's settings. */
	export let send;
	/** sendProblemOf's { field, text }, or null. */
	export let problem = null;
	/** This Marasi is too old for launch targets. */
	export let needsUpdate = false;

	const rule = "h-4 w-px flex-none bg-surface-300-600-token";
	const label = "flex-none text-3xs font-semibold uppercase tracking-wider opacity-80";
	const field = "h-7 flex-shrink border-0 bg-transparent p-0 focus:ring-0";

	$: host = hostOf(draft?.raw);

	let targetField;
	export const focus = () => targetField?.focus();
</script>

<div class="lp-target-strip flex h-9 flex-none items-center gap-2 border-b border-surface-300-600-token bg-surface-100 px-3 text-xs dark:bg-surface-800">
	<span class="flex items-center gap-1 {label}"><Crosshair size={12} />Target</span>
	<div class={rule}></div>
	{#if needsUpdate}
		<span role="status">Marasi needs an update</span>
	{:else}
		<SendField
			bind:this={targetField}
			class="{field} w-56 {problem?.field === 'target' ? 'text-error-500' : ''}"
			label="Target host and port"
			title="Where to connect. Empty follows the request's Host."
			placeholder={host ? `${host} (Host)` : "host:port"}
			invalid={problem?.field === "target"}
			value={send.target}
			onInput={(text) => store.setTarget(launchpadId, text)}
		/>
		<button
			type="button"
			class="flex-none text-dim-60 {send.target ? '' : 'invisible'}"
			title="Follow the Host"
			aria-label="Clear the target"
			on:click={() => store.setTarget(launchpadId, "")}><X size={12} /></button
		>
		{#if draft?.useHttps}
			<div class={rule}></div>
			<span class={label}>SNI</span>
			<SendField
				class="{field} w-40 {problem?.field === 'sni' ? 'text-error-500' : ''}"
				label="SNI"
				title="The server name the TLS handshake sends"
				placeholder="target host"
				invalid={problem?.field === "sni"}
				value={send.sni}
				onInput={(sni) => store.setSend(launchpadId, { sni })}
			/>
		{/if}
		{#if draft?.useHttps && send.raw}
			<div class={rule}></div>
			<span class={label}>ALPN</span>
			<SendField
				class="{field} w-32 {problem?.field === 'alpn' ? 'text-error-500' : ''}"
				label="ALPN"
				title="The protocols the TLS handshake offers, in order, such as h2,http/1.1. none offers no ALPN."
				placeholder="http/1.1"
				invalid={problem?.field === "alpn"}
				value={send.alpn}
				onInput={(alpn) => store.setSend(launchpadId, { alpn })}
			/>
		{/if}
		{#if problem}<span class="ml-auto min-w-0 truncate text-error-500" role="status">{problem.text}</span>{/if}
	{/if}
</div>
