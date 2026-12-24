<script>
	// Connect, Disconnect or Reconnect, by what the launchpad's connection
	// is, in one place and of one width in both of the target's controls. A
	// spinner takes the icon's place while one opens.
	import { LoaderCircle, Plug, RotateCw, Unplug } from "lucide-svelte";
	import { isOpen } from "./connections.js";

	export let launchpadId;
	/** connectionsOf's { current, all, opening, problem }, with `actions`: { connect, reconnect, disconnect }, each with its toasts. */
	export let connections;
	let extra = "";
	export { extra as class };

	$: ({ current: connection, opening, problem, actions } = connections);
	$: busy = opening.includes(connection?.ID ?? launchpadId);
	$: what = !connection
		? { label: "Connect", icon: Plug, title: problem?.text ?? "Open a connection and send every launch over it", off: !!problem, run: () => actions.connect(launchpadId) }
		: isOpen(connection)
			? { label: "Disconnect", icon: Unplug, title: "Close it for every launchpad", off: false, run: () => actions.disconnect(connection.ID) }
			: { label: "Reconnect", icon: RotateCw, title: "Open it again, for every launchpad on it", off: false, run: () => actions.reconnect(connection.ID) };
</script>

<button type="button" class="lp-connect flex-none {extra}" title={what.title} disabled={busy || what.off} on:click={what.run}>
	<span class="flex items-center justify-center gap-1.5">
		{#if busy}<LoaderCircle size={13} class="animate-spin" />{:else}<svelte:component this={what.icon} size={13} />{/if}
		{what.label}
	</span>
</button>
