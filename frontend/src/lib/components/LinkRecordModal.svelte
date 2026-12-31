<script>
	import { onMount } from "svelte";
	import {
		Autocomplete,
		getModalStore,
		getToastStore,
	} from "@skeletonlabs/skeleton";
	import { projectData } from "../../stores/projectData.js";
	import { X } from "lucide-svelte";
	import { toastDone, toastError } from "../toasts.js";
	import { filterRecordOptions, recordOptions } from "./selectRecordOptions.js";

	export let parent;
	export let recordStore;
	export let noun;
	export let emptyText;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	onMount(() => {
		projectData.ensureLoaded("logbook").catch(() => {});
	});
	$: placeholder = `Search for existing ${noun}...`;

	let input = "";
	let requestID = $modalStore[0]?.meta?.requestID ?? "";
	let mode = $modalStore[0]?.meta?.mode ?? "link";

	$: autocompleteOptions = recordOptions($recordStore, requestID, mode);
	const filter = () => filterRecordOptions(autocompleteOptions, input);
</script>

{#if $modalStore[0]}
	<div
		class="card p-4 space-y-3 text-sm w-[65%] max-w-[95vw] shadow-xl rounded-0 flex flex-col max-h-[90vh] text-surface-900-50-token"
	>
		<header class="flex justify-between items-center p-2">
			<h2 class="text-base font-bold">
				{mode === "link" ? "Link to" : "Unlink from"} {noun}
			</h2>
			<button
				class="text-base leading-none"
				aria-label="Close"
				on:click={modalStore.close}
			>
				<X size={18} />
			</button>
		</header>
		<input
			class="input h-8 py-1 text-sm border-0 ring-0 focus:border-0 focus:ring-0"
			type="search"
			name="search"
			bind:value={input}
			{placeholder}
			autocomplete="off"
		/>

		{#if autocompleteOptions.length > 0}
			<div
				class="card p-2 w-full max-h-[200px] overflow-y-auto mt-1 shadow-xl border border-surface-500 z-10 bg-white dark:bg-surface-700"
			>
				<Autocomplete
					bind:input
					options={autocompleteOptions}
					{filter}
					regionButton="w-full justify-start text-left truncate"
					on:selection={async (e) => {
						const selected = e.detail;
						const selectedID = selected.ID;
						input = "";

						try {
							if (mode === "link") {
								if (selected.Requests?.includes(requestID)) {
									toastDone(toastStore, "Already linked");
								} else {
									await recordStore.linkRequest(selectedID, requestID);
									toastDone(toastStore, "Linked");
								}
							} else {
								if (!selected.Requests?.includes(requestID)) {
									toastDone(toastStore, "Not linked");
								} else {
									await recordStore.unlinkRequest(selectedID, requestID);
									toastDone(toastStore, "Unlinked");
								}
							}
						} catch (err) {
							toastError(toastStore, mode === "link" ? "Failed to link" : "Failed to unlink", err.message);
						}

						modalStore.close();
					}}
				/>
			</div>
		{:else}
			<div class="p-4 text-center text-xs opacity-50 italic">
				{emptyText}
			</div>
		{/if}
	</div>
{/if}
