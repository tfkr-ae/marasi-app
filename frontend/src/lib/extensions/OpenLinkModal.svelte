<script>
	// Where a link in an extension's interface goes, registered as OpenLink
	// and asked by interface/parts/page.js when the extension wasn't approved
	// to send data out: an address can carry some. `meta` is
	// `{address, name, openLink, copyText}`.
	import { onDestroy } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { X } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { toastDone, toastError } from "../toasts.js";
	import { splitAddress } from "./interface/address.js";

	/** Skeleton passes its modal's parent props; unused. */
	export const parent = undefined;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const ownModal = $modalStore[0];
	const { address, name, openLink, copyText } = ownModal.meta;
	const { before, host, after } = splitAddress(address);
	const close = () => modalStore.update((queue) => queue.filter((m) => m !== ownModal));

	// The interface picks when this shows. A click or a key already on its way
	// must not land on Open.
	let ready = false;
	const timer = setTimeout(() => (ready = true), 1000);
	onDestroy(() => clearTimeout(timer));

	function open() {
		close();
		openLink(address).catch((err) => toastError(toastStore, "Link not opened", err));
	}
	function copy() {
		close();
		copyText(address).then(
			() => toastDone(toastStore, "Link copied"),
			(err) => toastError(toastStore, "Failed to copy", err),
		);
	}
	$: button = $phoneWidth ? "h-10 flex-1" : "";
</script>

<div
	class="card w-modal flex max-h-[85vh] flex-col bg-surface-50 text-surface-900-50-token shadow-xl dark:bg-surface-800"
	role="dialog"
	aria-label="Open link"
	data-testid="open-link"
>
	<header class="flex flex-none items-start justify-between gap-2 p-4 pb-3">
		<div class="min-w-0">
			<h2 class="break-all text-base font-bold">Open {host}?</h2>
			<p class="break-words text-xs text-dim-60">A link in {name}. Its address can carry project data.</p>
		</div>
		<button type="button" class="flex-none" aria-label="Close" on:click={close}><X size={16} aria-hidden="true" /></button>
	</header>
	<!-- Focusable, so the keys can scroll a long one. -->
	<!-- svelte-ignore a11y-no-noninteractive-tabindex -->
	<p class="mx-4 max-h-[40vh] min-h-0 select-text overflow-auto overscroll-contain break-all bg-surface-500/10 p-2 font-mono text-2xs leading-4" tabindex="0" role="region" aria-label="Address" data-testid="open-link-address"><span class="text-dim-60">{before}</span><strong>{host}</strong><span class="text-dim-60">{after}</span></p>
	<footer class="flex flex-none justify-end gap-2 p-4">
		<!-- svelte-ignore a11y-autofocus -->
		<button type="button" autofocus class="btn btn-sm {neutralVariant($modeCurrent)} {button}" on:click={close}>Cancel</button>
		<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)} {button}" on:click={copy}>Copy</button>
		<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)} {button}" disabled={!ready} on:click={open}>Open</button>
	</footer>
</div>
