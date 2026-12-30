<script>
	// Lightbox / inspect overlay for an inline artifact:<id> reference clicked
	// inside rendered Logbook Markdown. Reuses ArtifactPreview (Fit/Actual size
	// zoom, Copy Markdown, Download, plus text/PDF/video viewing) inside a
	// fixed backdrop registered with pageSheet for mobile back/close handling.
	import { onDestroy, onMount, tick } from "svelte";
	import { pageSheet } from "../overlayIsolation.js";
	import ArtifactPreview from "./ArtifactPreview.svelte";

	/** ArtifactMetadata: { ID, Filename, MimeType, Size }. */
	export let artifact;
	/** readArtifact(id) and downloadArtifact(id), as the Logbook store has them. */
	export let store;
	export let onClose = () => {};

	let dialogEl;
	let previousFocus = null;

	onMount(() => {
		previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		tick().then(() => {
			const closeBtn = dialogEl?.querySelector?.("[data-artifact-inspect-close]");
			if (closeBtn instanceof HTMLElement) closeBtn.focus();
			else dialogEl?.focus();
		});
	});

	onDestroy(() => {
		if (previousFocus && previousFocus.isConnected) previousFocus.focus();
	});

	function onKeydown(event) {
		if (event.key !== "Escape") return;
		event.preventDefault();
		event.stopImmediatePropagation();
		onClose();
	}
</script>

<svelte:window on:keydown|capture={onKeydown} />

<!-- Stop mousedown and click propagation so interacting with the overlay never
     bubbles into RecordText's click-to-edit handler underneath. -->
<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
<div
	class="logbook-artifact-inspect fixed inset-0 z-[1050] flex items-center justify-center p-4"
	data-artifact-inspect-overlay
	on:mousedown|stopPropagation
	on:click|stopPropagation
>
	<div
		class="absolute inset-0 bg-surface-backdrop-token"
		data-sheet-backdrop
		use:pageSheet={onClose}
		on:mousedown={onClose}
	></div>
	<div
		bind:this={dialogEl}
		tabindex="-1"
		class="logbook-artifact-inspect-dialog relative flex h-[min(85vh,52rem)] w-[min(92vw,72rem)] flex-col overscroll-contain bg-surface-50 shadow-2xl ring-1 ring-surface-500/30 dark:bg-surface-900"
		role="dialog"
		aria-modal="true"
		aria-label={artifact?.Filename || "Inspect artifact"}
	>
		<ArtifactPreview {artifact} {store} {onClose} />
	</div>
</div>

<style>
	:global(html.mobile .logbook-artifact-inspect) {
		padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
	}
	:global(html.mobile .logbook-artifact-inspect-dialog) {
		width: 100%;
		height: 100%;
		box-shadow: none;
	}
</style>
