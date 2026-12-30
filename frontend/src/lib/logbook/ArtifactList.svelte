<script>
	// A record's artifacts as rows to pick from, with an icon by how each
	// previews, its size, and a one-click Copy Markdown action. `compact` rows
	// (the record view's folded list) show only the icon, with the filename
	// and size in a tooltip.
	import { onDestroy } from "svelte";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import { Check, Copy, FileIcon, FileText, ImageIcon, Video } from "lucide-svelte";
	import { copyWithToast } from "../toasts.js";
	import { formatSize, previewOf } from "./artifacts.js";
	import { artifactTip } from "./evidenceFold.js";
	import { artifactMarkdown } from "./markdown.js";

	/** ArtifactMetadata: { ID, Filename, MimeType, Size }. */
	export let artifacts = [];
	/** The picked artifact's ID. */
	export let selected = null;
	/** The icon only, for the folded list. */
	export let compact = false;

	const toastStore = getToastStore();
	const ICONS = { image: ImageIcon, video: Video, pdf: FileText, text: FileText, file: FileIcon };

	let copiedId = null;
	let copiedTimer = null;
	onDestroy(() => clearTimeout(copiedTimer));

	function copyMarkdown(artifact) {
		const md = artifactMarkdown(artifact);
		if (!md) return;
		copyWithToast(toastStore, md, "Copied Markdown");
		copiedId = String(artifact.ID);
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copiedId = null), 1500);
	}
</script>

<div class="logbook-artifacts min-h-0 overflow-auto">
	{#each artifacts as artifact (artifact.ID)}
		{@const on = String(selected) === String(artifact.ID)}
		{#if compact}
			<button
				type="button"
				class="relative flex h-8 w-full items-center justify-center text-left text-2xs {on
					? 'bg-primary-500/20'
					: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
				aria-current={on ? "true" : undefined}
				title={artifactTip(artifact)}
				on:click={() => (selected = artifact.ID)}
			>
				{#if on}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
				<svelte:component this={ICONS[previewOf(artifact)]} size={14} class="flex-none text-primary-500" />
			</button>
		{:else}
			{@const isCopied = copiedId === String(artifact.ID)}
			<div
				class="group relative flex h-7 w-full items-center gap-1 pl-2 pr-1 text-2xs {on
					? 'bg-primary-500/20'
					: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
			>
				{#if on}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
				<button
					type="button"
					class="flex h-full min-w-0 flex-1 items-center gap-2 text-left"
					aria-current={on ? "true" : undefined}
					on:click={() => (selected = artifact.ID)}
				>
					<svelte:component this={ICONS[previewOf(artifact)]} size={13} class="flex-none text-primary-500" />
					<span class="min-w-0 flex-1 truncate" title={artifact.Filename}>{artifact.Filename}</span>
					<span class="flex-none text-3xs opacity-50">{formatSize(artifact.Size)}</span>
				</button>
				<button
					type="button"
					class="flex-none p-0.5 {isCopied
						? ''
						: 'text-dim-60 hover:text-surface-900 focus-visible:text-surface-900 dark:hover:text-surface-50 dark:focus-visible:text-surface-50'}"
					title={isCopied ? "Copied Markdown" : "Copy Markdown"}
					aria-label="Copy Markdown"
					data-copy-markdown={artifact.ID}
					on:click={() => copyMarkdown(artifact)}
				>
					{#if isCopied}<Check size={11} class="text-success-600 dark:text-success-400" aria-hidden="true" />{:else}<Copy size={11} aria-hidden="true" />{/if}
				</button>
			</div>
		{/if}
	{:else}
		<!-- The folded column is too narrow for it; the preview beside says it. -->
		{#if !compact}<p class="px-2 py-3 text-center text-2xs opacity-60">No artifacts</p>{/if}
	{/each}
</div>
