<script>
	// The project's launch connections, open and closed: under the desktop
	// sidebar's tree, and in a phone's Target pane (`wide`). Picking an open
	// one sends the open launchpad's launches over it.
	import { LoaderCircle, RotateCw, X } from "lucide-svelte";
	import ConnectionDot from "./ConnectionDot.svelte";
	import { aboutText, addressOf, isOpen } from "./connections.js";

	export let store;
	export let launchpadId;
	/** connectionsOf's { current, all, opening }, with `actions`: { reconnect, disconnect }, each with its toasts. */
	export let connections;
	export let wide = false;

	$: ({ current, all, opening, actions } = connections);
	$: icon = wide ? 16 : 12;
	$: act = `flex flex-none items-center justify-center opacity-60 hover:opacity-100 disabled:opacity-30 ${wide ? "h-11 w-10" : "h-6 w-6"}`;
</script>

{#each all as connection (connection.ID)}
	{@const open = isOpen(connection)}
	{@const mine = current?.ID === connection.ID}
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
				<span class="block !whitespace-normal break-words font-mono text-2xs {open ? '' : 'opacity-60'}">{connection.Name}</span>
				<span class="block !whitespace-normal text-3xs {open ? 'text-dim-60' : 'text-error-500'}">{aboutText(connection)}</span>
			</span>
		</button>
		{#if open}
			<button type="button" class={act} title="Disconnect" aria-label="Disconnect {connection.Name}" on:click={() => actions.disconnect(connection.ID)}><X size={icon} /></button>
		{:else}
			{@const busy = opening.includes(connection.ID)}
			<button type="button" class={act} title="Reconnect" aria-label="Reconnect {connection.Name}" disabled={busy} on:click={() => actions.reconnect(connection.ID)}
				>{#if busy}<LoaderCircle size={icon} class="animate-spin" />{:else}<RotateCw size={icon} />{/if}</button
			>
			<button type="button" class={act} title="Remove" aria-label="Remove {connection.Name}" disabled={busy} on:click={() => store.removeConnection(connection.ID)}><X size={icon} /></button>
		{/if}
	</div>
{/each}
