<script>
	// One artifact, previewed by its content type: an image to fit or at
	// actual size, video in a player, a PDF in a frame, text-like files as
	// text (JSON pretty-printed), and anything else as a Download card.
	// Bytes come from the store's readArtifact, saving from downloadArtifact.
	import { onDestroy } from "svelte";
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, Copy, Download, FileIcon, Maximize2, Minimize2, X } from "lucide-svelte";
	import DrawerEditor from "../ledger/DrawerEditor.svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { copyWithToast, toastError, toastDone } from "../toasts.js";
	import { lineWrap } from "../../stores";
	import { WRAP_SUSPENDED } from "../lineWrap.js";
	import { artifactBytes, artifactText, formatSize, previewOf } from "./artifacts.js";
	import { artifactMarkdown } from "./markdown.js";

	/** ArtifactMetadata: { ID, Filename, MimeType, Size }, or null. */
	export let artifact = null;
	/** readArtifact(id) and downloadArtifact(id), as the Logbook store has them. */
	export let store;
	/** Optional close handler when shown inside an inspect lightbox overlay. */
	export let onClose = null;

	const toastStore = getToastStore();

	let actual = false;
	let copied = false;
	let copiedTimer = null;
	// Whether a shown long string stopped the lines wrapping.
	let paused = false;
	let url = null;
	let text = "";
	// undefined while the bytes load, null when they could not be read.
	let loaded;
	let loadingID = null;

	$: primary = primaryVariant($modeCurrent);
	$: kind = artifact ? previewOf(artifact) : null;
	$: canCopyMarkdown = Boolean(artifact && artifact.ID != null && !String(artifact.ID).startsWith("staged-"));
	// Key on primitive ID + kind so unrelated Logbook store updates (e.g. typing
	// in an inline fix or edit modal) never reload or remount the same artifact.
	$: artifactKey = artifact ? `${artifact.ID}:${kind}` : "";
	let loadedKey = null;
	$: if (artifactKey !== loadedKey) {
		loadedKey = artifactKey;
		paused = false;
		copied = false;
		clearTimeout(copiedTimer);
		load(artifact, kind);
	}

	async function load(target, how) {
		release();
		text = "";
		loaded = undefined;
		loadingID = target?.ID ?? null;
		if (!target || how === "file") return (loaded = true);
		const full = await store.readArtifact(target.ID).catch((err) => {
			console.error("Reading the artifact failed:", err);
			return null;
		});
		if (loadingID !== target.ID) return;
		if (!full) return (loaded = null);
		const bytes = artifactBytes(full.Data);
		if (how === "text") text = artifactText(bytes, target);
		// A PDF frames from a blob URL, which WebKit and Chrome both allow.
		else url = URL.createObjectURL(new Blob([bytes], { type: how === "pdf" ? "application/pdf" : target.MimeType }));
		loaded = true;
	}

	function release() {
		if (url) URL.revokeObjectURL(url);
		url = null;
	}
	onDestroy(() => {
		clearTimeout(copiedTimer);
		release();
	});

	async function download() {
		try {
			if (await store.downloadArtifact(artifact.ID))
				toastDone(toastStore, "Saved");
		} catch (error) {
			toastError(toastStore, "Failed to save the artifact", error);
		}
	}

	function copyMarkdown() {
		if (!canCopyMarkdown) return;
		const md = artifactMarkdown(artifact);
		if (!md) return;
		copyWithToast(toastStore, md, "Copied Markdown");
		copied = true;
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copied = false), 1500);
	}

	const quiet =
		"flex-none p-0.5 text-dim-60 hover:text-surface-900 focus-visible:text-surface-900 dark:hover:text-surface-50 dark:focus-visible:text-surface-50";
</script>

{#if artifact}
	<div class="logbook-artifact flex h-full min-h-0 flex-col" data-preview={kind}>
		<div class="flex h-7 flex-none items-center gap-2 border-b border-surface-500/30 px-2 text-2xs">
			<span class="min-w-0 flex-1 truncate font-semibold" title={artifact.Filename}>{artifact.Filename}</span>
			<span class="flex-none font-mono text-3xs opacity-60"
				>{artifact.MimeType || "unknown"} · {formatSize(artifact.Size)}</span
			>
			{#if kind === "image"}
				<button type="button" class={quiet} title={actual ? "Fit" : "Actual size"} on:click={() => (actual = !actual)}>
					{#if actual}<Minimize2 size={12} />{:else}<Maximize2 size={12} />{/if}
				</button>
			{:else if kind === "text" && paused}
				<span class="logbook-wrap-suspended flex-none text-3xs opacity-60" title={WRAP_SUSPENDED}>Not wrapped</span>
			{/if}
			{#if canCopyMarkdown}
				<button
					type="button"
					class={quiet}
					title={copied ? "Copied Markdown" : "Copy Markdown"}
					aria-label="Copy Markdown"
					data-copy-markdown
					on:click={copyMarkdown}
				>
					{#if copied}<Check size={12} class="text-success-600 dark:text-success-400" aria-hidden="true" />{:else}<Copy size={12} aria-hidden="true" />{/if}
				</button>
			{/if}
			<button type="button" class={quiet} title="Download" aria-label="Download" on:click={download}
				><Download size={12} aria-hidden="true" /></button
			>
			{#if onClose}
				<button
					type="button"
					class={quiet}
					title="Close (Esc)"
					aria-label="Close"
					data-artifact-inspect-close
					on:click={onClose}
				><X size={13} aria-hidden="true" /></button>
			{/if}
		</div>
		<div class="min-h-0 flex-1 {kind === 'text' ? '' : 'overflow-auto overscroll-contain'} bg-surface-100/60 dark:bg-surface-900/60">
			{#if loaded === undefined}
				<p class="p-8 text-center text-2xs opacity-50">Loading…</p>
			{:else if loaded === null}
				<p class="p-8 text-center text-2xs opacity-60">Could not read the artifact</p>
			{:else if kind === "image"}
				<div class="flex min-h-full items-center justify-center p-2">
					<img
						src={url}
						alt={artifact.Filename}
						class={actual ? "max-w-none" : "max-h-full max-w-full object-contain"}
					/>
				</div>
			{:else if kind === "video"}
				<div class="flex h-full items-center justify-center bg-black p-2">
					<!-- svelte-ignore a11y-media-has-caption -->
					<video src={url} controls class="max-h-full max-w-full"></video>
				</div>
			{:else if kind === "pdf"}
				<iframe title={artifact.Filename} src={url} class="h-full w-full border-0 bg-white"></iframe>
			{:else if kind === "text"}
				<div class="h-full bg-white pt-[3px] dark:bg-[#282c34]">
					{#key artifact.ID}<DrawerEditor findKey="logbook:artifact" value={text} wrap={$lineWrap} on:suspend={(e) => (paused = e.detail)} />{/key}
				</div>
			{:else}
				<div class="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-2xs">
					<FileIcon size={28} class="opacity-50" />
					<span class="font-semibold">{artifact.Filename}</span>
					<span class="opacity-60">{artifact.MimeType || "Unknown type"} · {formatSize(artifact.Size)}</span>
					<button type="button" class="btn btn-sm mt-1 {primary}" on:click={download}
						><Download size={12} class="mr-1" />Download</button
					>
				</div>
			{/if}
		</div>
	</div>
{:else}
	<p class="p-8 text-center text-2xs opacity-60">No artifacts</p>
{/if}
