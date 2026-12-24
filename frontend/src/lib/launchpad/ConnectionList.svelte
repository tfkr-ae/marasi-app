<script>
	// The project's launch connections, open and closed: under the desktop
	// sidebar's tree, and in a phone's Target pane (`wide`). Picking an open
	// one sends the open launchpad's launches over it.
	import { LoaderCircle, RotateCw, X } from "lucide-svelte";
	import ConnectionDot from "./ConnectionDot.svelte";
	import { addressOf, isOpen, isOwnName, kindText, stateText } from "./connections.js";

	export let store;
	export let launchpadId;
	export let connections = [];
	/** The store's state.connecting. */
	export let connecting = [];
	/** The ID of the launchpad's own connection, or null. */
	export let current = null;
	/** { reconnect, disconnect }, each with its toasts. */
	export let actions;
	export let wide = false;

	$: icon = wide ? 16 : 12;
	$: act = `flex flex-none items-center justify-center opacity-60 hover:opacity-100 disabled:opacity-30 ${wide ? "h-11 w-10" : "h-6 w-6"}`;
	const describe = (connection) => [isOwnName(connection) && addressOf(connection), stateText(connection), isOpen(connection) && kindText(connection)].filter(Boolean).join(" · ");
</script>

{#each connections as connection (connection.ID)}
	{@const open = isOpen(connection)}
	{@const mine = current === connection.ID}
	<div class="lp-connection flex items-center border-l-2 pr-1.5 {mine ? 'border-primary-500 bg-primary-500/20' : 'border-transparent'}" data-state={connection.State}>
		<button
			type="button"
			class="flex min-w-0 flex-1 items-center gap-2 pl-2.5 text-left {wide ? 'py-2' : 'py-1'} {open && !mine ? 'hover:bg-surface-500/10' : 'cursor-default'}"
			title={open && !mine ? `Launch over ${addressOf(connection)}` : addressOf(connection)}
			aria-pressed={mine}
			disabled={!open || !launchpadId}
			on:click={() => store.useConnection(launchpadId, connection.ID)}
		>
			<ConnectionDot {connection} />
			<span class="min-w-0 flex-1">
				<span class="block truncate font-mono text-2xs {open ? '' : 'opacity-60'}">{connection.Name}</span>
				<span class="block text-3xs {open ? 'text-dim-60' : 'text-error-500'}">{describe(connection)}</span>
			</span>
		</button>
		{#if open}
			<button type="button" class={act} title="Disconnect" aria-label="Disconnect {connection.Name}" on:click={() => actions.disconnect(connection.ID)}><X size={icon} /></button>
		{:else}
			{@const busy = connecting.includes(connection.ID)}
			<button type="button" class={act} title="Reconnect" aria-label="Reconnect {connection.Name}" disabled={busy} on:click={() => actions.reconnect(connection.ID)}
				>{#if busy}<LoaderCircle size={icon} class="animate-spin" />{:else}<RotateCw size={icon} />{/if}</button
			>
			<button type="button" class={act} title="Remove" aria-label="Remove {connection.Name}" disabled={busy} on:click={() => store.removeConnection(connection.ID)}><X size={icon} /></button>
		{/if}
	</div>
{/each}
