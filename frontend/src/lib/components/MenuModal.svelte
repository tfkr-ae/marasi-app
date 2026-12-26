<script>
    import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
    import { X } from "lucide-svelte";
    import { primaryVariant } from "../launchpad/format.js";

    export let parent;
    let input = "";
	const modalStore = getModalStore();
	const cBase = 'card p-4 w-modal shadow-xl space-y-3 text-sm text-surface-900-50-token';
    function onInput() {
        $modalStore[0].response(input);
        modalStore.close();
    }
</script>

{#if $modalStore[0]}
    <div class="modal-example-form {cBase} rounded-0">
		<header class="flex justify-between items-center">
			<h2 class="text-base font-bold">
				{$modalStore[0].title ?? '(title missing)'}
			</h2>
			<button class="text-2xl leading-none" aria-label="Close" on:click={modalStore.close}>
				<X size={16} />
			</button>
		</header>
		{#if $modalStore[0].body}
			<p>{$modalStore[0].body}</p>
		{/if}
		<form class="space-y-3" on:submit|preventDefault={onInput}>
			<label class="label">
				<input class="input h-8 py-1 text-sm bg-white dark:bg-surface-700 border-0 ring-0 focus:border-0 focus:ring-0" type="text" placeholder={$modalStore[0].meta?.placeholder ?? "Request No."} bind:value={input}/>
			</label>
		<!-- prettier-ignore -->
		<footer class="modal-footer {parent.regionFooter}">
			<button class="btn btn-sm {primaryVariant($modeCurrent)}">{$modalStore[0].buttonTextSubmit ?? "Continue"}</button>
        </footer>
        </form>
    </div>
{/if}
