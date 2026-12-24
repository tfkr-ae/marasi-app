<script>
	// The Ledger's table before the project's first pair: whether the listener
	// is on, and the way to get traffic. Home's checklist has the other clients.
	import { createEventDispatcher } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Play } from "lucide-svelte";
	import { ChromeIcon } from "svelte-feather-icons";
	import { neutralButton, primaryButton } from "../launchpad/format.js";
	/** capture.js's proxyAddress, or null while the listener is off. */
	export let proxy = null;
	export let listenerBusy = false;
	/** A phone starts no Chrome. */
	export let mobile = false;
	const dispatch = createEventDispatcher();
	$: primary = `${primaryButton($modeCurrent)} gap-1.5 text-xs`;
	$: neutral = `${neutralButton($modeCurrent)} gap-1.5 text-xs`;
</script>

<div class="pointer-events-none absolute inset-0 flex items-center justify-center p-4 pt-10 font-sans" data-testid="ledger-empty">
	<div class="pointer-events-auto text-center">
		<h2 class="text-sm font-bold">{proxy ? "No traffic yet" : "Listener is off"}</h2>
		<p class="mt-1 text-2xs text-dim-70 {proxy ? 'font-mono' : ''}">{proxy ?? "Not capturing"}</p>
		<div class="mt-3 flex flex-wrap justify-center gap-2">
			{#if !proxy}
				<button type="button" class={primary} disabled={listenerBusy} on:click={() => dispatch("startListener")}>
					<Play size={14} aria-hidden="true" /><span>Start Listener</span>
				</button>
			{:else}
				{#if !mobile}
					<button type="button" class={primary} on:click={() => dispatch("startChrome")}>
						<ChromeIcon size="14" /><span>Start Chrome</span>
					</button>
				{/if}
				<button type="button" class={mobile ? primary : neutral} on:click={() => dispatch("otherClient")}>
					{mobile ? "Connect a client" : "Another client"}
				</button>
			{/if}
		</div>
	</div>
</div>
