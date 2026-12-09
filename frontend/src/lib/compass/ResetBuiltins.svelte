<script>
	// Reset built-ins, on the Global section of Compass and of Settings ›
	// Scope: restores the shipped noise rules on this machine. The open
	// project's copies follow from scope.updated, the list from
	// scope.globals.updated. At phone width it reads a short Reset.
	import { getToastStore } from "@skeletonlabs/skeleton";
	import { RotateCcw } from "lucide-svelte";
	import { phoneWidth } from "../platform.js";
	import { toastDone, toastError } from "../toasts.js";
	import { globalScopeStore } from "../../stores/scopeStore.js";

	export let disabled = false;

	const toastStore = getToastStore();
	let busy = false;

	async function reset() {
		busy = true;
		try {
			await globalScopeStore.resetBuiltins();
			toastDone(toastStore, "Built-ins reset");
		} catch (err) {
			toastError(toastStore, "Failed to reset the built-ins", err);
		} finally {
			busy = false;
		}
	}
</script>

<button
	type="button"
	class="flex items-center gap-1 font-normal text-dim-60 hover:text-dim-100 disabled:opacity-50 {$phoneWidth ? 'h-full px-1 text-2xs' : ''}"
	title="Restore the shipped noise rules"
	disabled={disabled || busy}
	data-testid="scope-reset-builtins"
	on:click|stopPropagation={reset}><RotateCcw size={$phoneWidth ? 13 : 11} />{$phoneWidth ? "Reset" : "Reset built-ins"}</button
>
