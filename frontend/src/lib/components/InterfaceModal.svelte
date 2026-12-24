<script>
	import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { service } from "../service/index.js";
	import { listenerEndpoint, listenerOptions, listenerStart, startingInterface } from "../listenerInterfaces.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { onMount } from "svelte";
	import { marasiConfig } from "../../stores";
	import { homeStore } from "../../stores/homeStore.js";
	import { X } from "lucide-svelte";

	export let parent;
	let interfaceList = [];
	let selectedInterface = 0;
	// Active uses the running listener; off remembers the last active one,
	// else falls back to the app's default listener.
	const start = listenerStart($homeStore.listener, $marasiConfig, $homeStore.lastListener);
	let port = start.port;
	const modalStore = getModalStore();
	const cBase = 'card p-4 w-modal shadow-xl space-y-3 text-sm bg-surface-50-800-token text-surface-900-50-token';
	const cForm = 'space-y-3';
	function onInput() {
		const addr = interfaceList[selectedInterface]?.address;
		if (addr && port !== "" && port !== null && port !== undefined) {
			$modalStore[0].response({ addr, port: port.toString() });
			modalStore.close();
		}
	}
	function onStop() {
		$modalStore[0].response({ action: "stop" });
		modalStore.close();
	}
	onMount(() => {
		// The service host's interfaces, so a remote offers its own, plus all interfaces.
		listenerOptions(service)
			.then((options) => {
				interfaceList = options;
				selectedInterface = startingInterface(interfaceList, start.address);
			})
			.catch((error) => console.error("Reading the service's interfaces failed:", error));
	});
</script>

{#if $modalStore[0]}
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div class="modal-example-form {cBase} rounded-0" on:keydown={(event) => {
		if (event.key === 'Escape') {
			event.stopImmediatePropagation();
			modalStore.close();
		}
	}}>
		<header class="flex justify-between items-center">
			<div class="flex items-center gap-2">
				<h2 class="text-base font-bold">
					{$modalStore[0].title ?? '(title missing)'}
				</h2>
				<span class="flex items-center gap-1.5 text-xs opacity-75" data-testid="listener-modal-status">
					<span
						class={"h-2 w-2 rounded-full " +
							($homeStore.listener.status ? "bg-success-500" : "bg-primary-500")}
					></span>
					{$homeStore.listener.status
						? listenerEndpoint($homeStore.listener)
						: "Off"}
				</span>
			</div>
			<button type="button" class="-m-1 p-1 leading-none" aria-label="Close" on:click={modalStore.close}>
				<X size={16} />
			</button>
		</header>
		<form class="modal-form {cForm}" on:submit|preventDefault={onInput}>
			<label class="block space-y-1">
				<span class="text-xs">Interface</span>
				<select bind:value={selectedInterface} class="select field-focus h-8 py-1 text-sm bg-white dark:bg-surface-700 border-0 ring-0 focus:border-0 focus:ring-0">
					{#each interfaceList as option, index (option.address)}
						<option value={index}>{option.label}</option>
					{/each}
				</select>
			</label>
			<label class="block space-y-1">
				<span class="text-xs">Port</span>
				<input
					class="input field-focus h-8 py-1 text-sm bg-white dark:bg-surface-700 border-0 ring-0 focus:border-0 focus:ring-0"
					type="number"
					name="listener-port"
					autocomplete="off"
					bind:value={port}
					placeholder="8080"
				/>
			</label>
			<footer class="modal-footer flex items-center {$homeStore.listener.status ? 'justify-between' : 'justify-end'} gap-2">
				{#if $homeStore.listener.status}
					<button
						type="button"
						class="btn btn-sm {neutralVariant($modeCurrent)}"
						data-testid="listener-modal-stop"
						disabled={$homeStore.listenerBusy}
						on:click={onStop}
					>
						Stop Listener
					</button>
				{/if}
				<button
					type="submit"
					class="btn btn-sm {primaryVariant($modeCurrent)}"
					data-testid="listener-modal-submit"
					disabled={$homeStore.listenerBusy}
				>
					{$homeStore.listener.status ? "Update" : "Start Listener"}
				</button>
			</footer>
		</form>
	</div>
{/if}

<style>
	/* Chrome, Safari, Edge, Opera */
input::-webkit-outer-spin-button,
input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

/* Firefox */
input[type=number] {
  -moz-appearance: textfield;
}
</style>
