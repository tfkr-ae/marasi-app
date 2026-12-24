<script>
	// The Target strip: where the open launchpad's launches go, on one line
	// under the header, in the style of Compass's Test strip. It shows while
	// Advanced is on, except at phone width, where TargetPane.svelte holds
	// the same settings. TLS is the header's HTTPS switch. On a
	// launch connection, its name, address and state take the fields' place.
	// Connect and the menu of connections end the strip, each at a fixed
	// width. A problem has room of its own before them, so nothing moves.
	// Where one line is too short (a narrow window, a large text size) the
	// strip takes another, rather than cutting text.
	import { Crosshair, X } from "lucide-svelte";
	import ConnectButton from "./ConnectButton.svelte";
	import ConnectionDot from "./ConnectionDot.svelte";
	import ConnectionMenu from "./ConnectionMenu.svelte";
	import SendField from "./SendField.svelte";
	import { addressOf, alpnText, isOpen, isOwnName, kindText, stateText } from "./connections.js";
	import { hostOf } from "./sending.js";

	export let store;
	export let launchpadId;
	export let draft;
	/** sendOf's settings. */
	export let send;
	/** sendProblemOf's { field, text }, or null. */
	export let problem = null;
	/** connectionOf's, whose own target takes the settings' place, or null. */
	export let connection = null;
	/** The store's lists: state.connections and state.connecting. */
	export let connections = [];
	export let connecting = [];
	/** connectProblemOf's { field, text }, or null. */
	export let connectProblem = null;
	/** { connect, reconnect, disconnect }, each with its toasts. */
	export let connectionActions;
	/** This Marasi is too old for launch targets. */
	export let needsUpdate = false;

	const rule = "h-4 w-px flex-none bg-surface-300-600-token";
	const label = "flex-none text-3xs font-semibold uppercase tracking-wider opacity-80";
	const field = "h-7 flex-shrink border-0 bg-transparent p-0 focus:ring-0";
	// One line of the strip, whose bottom border is part of its 2.25rem.
	const line = "min-h-[calc(2.25rem-1px)]";
	// A field with its label: at least its flex basis, up to all it asks for.
	const group = `flex min-w-0 max-w-max flex-grow items-center gap-2 ${line}`;

	$: host = hostOf(draft?.raw);

	$: details = !connection
		? []
		: [
				{ text: isOwnName(connection) && addressOf(connection), mono: true },
				{ text: kindText(connection) },
				{ name: "SNI", text: connection.SNI, mono: true },
				{ name: "ALPN", text: alpnText(connection), mono: true },
			].filter(({ text }) => text);

	let targetField;
	export const focus = () => targetField?.focus();
</script>

<div class="lp-target-strip relative z-20 flex flex-none border-b border-surface-300-600-token bg-surface-100 text-xs dark:bg-surface-800">
	<div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 pl-3 pr-2">
		{#if needsUpdate}
			<div class="{group} flex-shrink-0">
				<span class="flex items-center gap-1 {label}"><Crosshair size={12} />Target</span>
				<div class={rule}></div>
				<span role="status">Marasi needs an update</span>
			</div>
		{:else if connection}
			<div class="flex min-w-0 items-center gap-2 {line}">
				<span class="flex items-center gap-1 {label}"><Crosshair size={12} />Target</span>
				<div class={rule}></div>
				<ConnectionDot {connection} />
				<span class="lp-connection-name min-w-0 break-all font-mono" title={connection.Name}>{connection.Name}</span>
				<button type="button" class="flex-none text-dim-60" title="New connection for each launch" aria-label="Leave the connection" on:click={() => store.useConnection(launchpadId, null)}
					><X size={12} /></button
				>
				<span class="flex-none {isOpen(connection) ? 'text-dim-60' : 'text-error-500'}" role="status">{stateText(connection)}</span>
			</div>
			<!-- What doesn't fit wraps out of sight whole, rather than being cut: the tooltip has it all. -->
			<div class="flex h-[calc(2.25rem-1px)] min-w-0 flex-1 flex-wrap gap-x-2 overflow-hidden" title={details.map(({ name, text }) => [name, text].filter(Boolean).join(" ")).join(" · ")}>
				{#each details as { name, text, mono }}
					<span class="flex h-full flex-none items-center gap-2">
						<span class={rule}></span>
						{#if name}<span class={label}>{name}</span>{/if}
						<span class={mono ? "font-mono" : ""}>{text}</span>
					</span>
				{/each}
			</div>
			<!-- A closed connection's reason is its state already. -->
			<span class="lp-target-problem ml-auto whitespace-nowrap text-error-500" role="status">{problem && isOpen(connection) ? problem.text : ""}</span>
		{:else}
			<div class="{group} basis-[12.125rem]">
				<span class="flex items-center gap-1 {label}"><Crosshair size={12} />Target</span>
				<div class={rule}></div>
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
			</div>
			{#if draft?.useHttps}
				<div class="{group} basis-[7.25rem]">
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
				</div>
			{/if}
			{#if draft?.useHttps && send.raw}
				<div class="{group} basis-[6.5rem]">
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
				</div>
			{/if}
			<!-- Its room is there without a problem too, so one never moves the fields or adds a line. -->
			<span class="lp-target-problem ml-auto flex min-w-[6.5rem] items-center justify-end whitespace-nowrap text-error-500 {line}" role="status">{problem?.text ?? ""}</span>
		{/if}
	</div>
	{#if !needsUpdate}
		<div class="flex flex-none items-start border-l border-surface-300-600-token">
			<ConnectButton
				class="h-[calc(2.25rem-1px)] w-28 {connection && !isOpen(connection) ? 'text-primary-500' : ''} enabled:hover:bg-surface-500/15 disabled:opacity-40"
				{launchpadId}
				{connection}
				{connecting}
				problem={connectProblem}
				actions={connectionActions}
			/>
			<ConnectionMenu {connections} current={connection?.ID ?? null} onPick={(id) => store.useConnection(launchpadId, id)} />
		</div>
	{/if}
</div>
