<script>
	// Lazily loads a modal component on first open so root +layout.svelte does
	// not pull all 22 modals (and their CodeMirror/render/logbook trees) into
	// the initial startup bundle.
	import { tick } from "svelte";
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import { mobile } from "../platform.js";
	import { toastError } from "../toasts.js";

	export let load;
	export let parent;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const PREFERRED_INPUT =
		'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([readonly]):not([disabled]), textarea:not([readonly]):not([disabled]), select:not([disabled])';
	const FOCUSABLE =
		'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

	let Component = null;
	let activeLoad = null;
	let anchor = null;

	async function afterMount() {
		await tick();
		const backdrop = anchor?.closest?.(".modal-backdrop");
		if (!backdrop) return;
		// Skeleton's Modal evaluates overflow-y once when modalElement mounts
		// (while LazyModal had 0 height). Re-apply overflow-y-auto for tall modals.
		const modalEl = backdrop.querySelector(".modal");
		const height = modalEl?.clientHeight || modalEl?.firstElementChild?.clientHeight || 0;
		if (height > window.innerHeight) {
			backdrop.classList.remove("overflow-y-hidden");
			backdrop.classList.add("overflow-y-auto");
		}
		// Move initial keyboard focus into the lazily mounted modal on desktop if
		// focus is still stranded on the backdrop or outside the modal.
		if ($mobile) return;
		const active = document.activeElement;
		const inside = active && backdrop.contains(active) && active !== backdrop;
		if (!inside) {
			const target = backdrop.querySelector("[autofocus]") || backdrop.querySelector(PREFERRED_INPUT) || backdrop.querySelector(FOCUSABLE);
			target?.focus?.({ preventScroll: true });
		}
	}

	$: if (load && load !== activeLoad) {
		activeLoad = load;
		Component = null;
		const current = load;
		current()
			.then((mod) => {
				if (activeLoad !== current) return;
				Component = mod.default;
				afterMount();
			})
			.catch((err) => {
				if (activeLoad !== current) return;
				console.error("Failed to load modal:", err);
				toastError(toastStore, "Could not open dialog");
				modalStore.close();
			});
	}
</script>

<span class="hidden" bind:this={anchor}></span>
{#if Component}
	<svelte:component this={Component} {parent} {...$$restProps} />
{/if}
