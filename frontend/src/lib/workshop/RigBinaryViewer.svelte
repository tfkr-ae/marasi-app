<script>
	// Read-only binary asset viewer for Workshop → Rigs:
	// shows MIME type, formatted byte size, image preview when previewable,
	// and a Delete button. Binary entries are preserved verbatim as base64 on save.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { FileArchive, Image, Trash2 } from "lucide-svelte";
	import { formatBytes } from "../home/overview.js";
	import { neutralVariant } from "../launchpad/format.js";
	import { isImageMime } from "./rigFiles.js";

	export let path = "";
	export let entry = null;
	export let onDelete = () => {};

	$: mime = entry?.mime_type || "application/octet-stream";
	$: size = entry?.size_bytes ?? 0;
	$: canPreviewImage = isImageMime(mime, path) && Boolean(entry?.content);
	$: dataUrl = canPreviewImage ? `data:${mime};base64,${entry.content}` : "";
</script>

<div class="flex h-full min-h-0 flex-col overflow-auto overscroll-contain bg-surface-50 p-4 text-xs dark:bg-surface-900" data-testid="workshop-binary-viewer">
	<div class="flex flex-wrap items-center justify-between gap-2 border border-surface-500/30 bg-surface-100 px-3 py-2 dark:bg-surface-800">
		<div class="flex min-w-0 items-center gap-2">
			{#if canPreviewImage}
				<Image size={15} class="flex-none text-dim-60" aria-hidden="true" />
			{:else}
				<FileArchive size={15} class="flex-none text-dim-60" aria-hidden="true" />
			{/if}
			<div class="min-w-0">
				<div class="truncate font-mono font-semibold">{path}</div>
				<div class="font-mono text-3xs tabular-nums text-dim-60">
					Binary asset &middot; {mime} &middot; {formatBytes(size)}
				</div>
			</div>
		</div>
		<button
			type="button"
			class="btn btn-sm flex-none {neutralVariant($modeCurrent)}"
			on:click={() => onDelete(path)}
		>
			<Trash2 size={13} class="mr-1" aria-hidden="true" />
			Delete asset
		</button>
	</div>

	{#if canPreviewImage}
		<div class="mt-4 flex h-64 min-h-[12rem] flex-1 items-center justify-center border border-surface-500/20 bg-surface-100 p-4 dark:bg-surface-800">
			<img
				src={dataUrl}
				alt={path}
				width="320"
				height="320"
				class="max-h-full max-w-full object-contain"
			/>
		</div>
	{:else}
		<div class="mt-4 flex flex-1 flex-col items-center justify-center gap-1 border border-surface-500/20 bg-surface-100 p-6 text-center dark:bg-surface-800">
			<p class="font-semibold">Binary asset</p>
			<p class="max-w-sm text-2xs text-dim-60">
				Read-only &middot; preserved verbatim on save.
			</p>
		</div>
	{/if}
</div>
