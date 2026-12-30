<script>
	// Renders strictly offline-safe GitHub Flavored Markdown for Logbook text
	// fields. Loads referenced current-record image artifacts through the
	// Logbook store's readArtifact cache into revoked-on-unmount blob URLs,
	// opens clicked external http(s) links via Go's OpenLink binding, and
	// inspects or downloads clicked artifact:<id> references without triggering
	// inline editing.
	import { onDestroy } from "svelte";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import { OpenLink } from "../bindings/github.com/tfkr-ae/marasi-app/app.js";
	import { toastDone, toastError } from "../toasts.js";
	import ArtifactInspect from "./ArtifactInspect.svelte";
	import { artifactBytes, previewOf } from "./artifacts.js";
	import { renderMarkdown, safeExternalUrl } from "./markdown.js";

	export let text = "";
	/** The current record's Artifacts array; artifact:<id> resolves strictly within it. */
	export let artifacts = [];
	/** Logbook store exposing readArtifact(id) and downloadArtifact(id). */
	export let store = null;

	const toastStore = getToastStore();

	// Map of artifact ID -> blob URL string, or null when loading failed.
	let artifactUrls = {};
	let neededImageIds = new Set();
	const inFlight = new Set();
	let destroyed = false;
	let inspected = null;

	$: artifactsById = new Map((artifacts ?? []).filter((a) => a && a.ID != null).map((a) => [String(a.ID), a]));
	$: rendered = renderMarkdown(text, { artifacts, artifactUrls });
	$: syncImageBlobs(rendered.imageArtifactIds, artifactsById, store);
	$: if (inspected && !artifactsById.has(String(inspected.ID))) inspected = null;

	function syncImageBlobs(neededIds, byId, currentStore) {
		const needed = new Set(neededIds);
		neededImageIds = needed;
		let removed = false;
		const next = { ...artifactUrls };
		for (const id of Object.keys(next)) {
			if (!needed.has(id) || !byId.has(id)) {
				if (typeof next[id] === "string") URL.revokeObjectURL(next[id]);
				delete next[id];
				removed = true;
			}
		}
		if (removed) artifactUrls = next;
		if (!currentStore?.readArtifact) return;

		for (const id of neededIds) {
			if (Object.hasOwn(next, id) || inFlight.has(id)) continue;
			const artifact = byId.get(id);
			if (!artifact) continue;
			loadImageBlob(id, artifact, currentStore);
		}
	}

	async function loadImageBlob(id, artifact, currentStore) {
		inFlight.add(id);
		try {
			const full = await currentStore.readArtifact(artifact.ID);
			if (destroyed || !artifactsById.has(id) || !neededImageIds.has(id)) return;
			const bytes = artifactBytes(full?.Data);
			const blobUrl = URL.createObjectURL(
				new Blob([bytes], { type: artifact.MimeType || full?.MimeType || "application/octet-stream" }),
			);
			if (typeof artifactUrls[id] === "string") URL.revokeObjectURL(artifactUrls[id]);
			artifactUrls = { ...artifactUrls, [id]: blobUrl };
		} catch (error) {
			console.error("Reading inline artifact failed:", error);
			if (!destroyed && artifactsById.has(id) && neededImageIds.has(id)) {
				artifactUrls = { ...artifactUrls, [id]: null };
			}
		} finally {
			inFlight.delete(id);
		}
	}

	onDestroy(() => {
		destroyed = true;
		for (const url of Object.values(artifactUrls)) {
			if (typeof url === "string") URL.revokeObjectURL(url);
		}
	});

	async function handleClick(event) {
		const target = event.target?.closest ? event.target : event.target?.parentElement;
		if (!target) return;

		const externalEl = target.closest("[data-external-link]");
		if (externalEl) {
			event.preventDefault();
			event.stopPropagation();
			const href = safeExternalUrl(externalEl.getAttribute("data-external-link"));
			if (!href) return;
			try {
				await OpenLink(href);
			} catch (error) {
				toastError(toastStore, "Link not opened", error);
			}
			return;
		}

		const inspectEl = target.closest("[data-artifact-inspect]");
		if (inspectEl) {
			event.preventDefault();
			event.stopPropagation();
			const artifact = artifactsById.get(inspectEl.getAttribute("data-artifact-inspect") ?? "");
			if (artifact) inspected = artifact;
			return;
		}

		const linkEl = target.closest("[data-artifact-link]");
		if (linkEl) {
			event.preventDefault();
			event.stopPropagation();
			const artifact = artifactsById.get(linkEl.getAttribute("data-artifact-link") ?? "");
			if (!artifact) return;
			if (previewOf(artifact) === "file" && store?.downloadArtifact) {
				try {
					if (await store.downloadArtifact(artifact.ID)) toastDone(toastStore, "Saved");
				} catch (error) {
					toastError(toastStore, "Failed to save the artifact", error);
				}
			} else {
				inspected = artifact;
			}
		}
	}
</script>

<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
<div class="logbook-markdown break-words text-xs leading-relaxed" on:click={handleClick}>
	{@html rendered.html}
</div>

{#if inspected && store}
	<ArtifactInspect artifact={inspected} {store} onClose={() => (inspected = null)} />
{/if}

<style>
	.logbook-markdown :global(> :first-child) {
		margin-top: 0;
	}
	.logbook-markdown :global(> :last-child) {
		margin-bottom: 0;
	}
	.logbook-markdown :global(h1),
	.logbook-markdown :global(h2),
	.logbook-markdown :global(h3),
	.logbook-markdown :global(h4),
	.logbook-markdown :global(h5),
	.logbook-markdown :global(h6) {
		font-weight: 700;
		line-height: 1.3;
		margin: 0.85em 0 0.35em;
		text-wrap: balance;
	}
	.logbook-markdown :global(h1) {
		font-size: 1.35em;
		border-bottom: 1px solid rgb(var(--color-surface-500) / 0.25);
		padding-bottom: 0.2em;
	}
	.logbook-markdown :global(h2) {
		font-size: 1.2em;
		border-bottom: 1px solid rgb(var(--color-surface-500) / 0.2);
		padding-bottom: 0.15em;
	}
	.logbook-markdown :global(h3) {
		font-size: 1.08em;
	}
	.logbook-markdown :global(h4),
	.logbook-markdown :global(h5),
	.logbook-markdown :global(h6) {
		font-size: 1em;
	}
	.logbook-markdown :global(p) {
		margin: 0.5em 0;
	}
	.logbook-markdown :global(ul),
	.logbook-markdown :global(ol) {
		margin: 0.5em 0;
		padding-left: 1.5em;
	}
	.logbook-markdown :global(ul) {
		list-style-type: disc;
	}
	.logbook-markdown :global(ol) {
		list-style-type: decimal;
	}
	.logbook-markdown :global(li) {
		margin: 0.15em 0;
	}
	.logbook-markdown :global(li:has(> input.md-checkbox)) {
		list-style-type: none;
		margin-left: -1.25em;
	}
	.logbook-markdown :global(input.md-checkbox) {
		vertical-align: middle;
		margin-right: 0.35em;
	}
	.logbook-markdown :global(blockquote) {
		margin: 0.5em 0;
		padding: 0.15em 0 0.15em 0.75em;
		border-left: 2px solid rgb(var(--color-primary-500) / 0.6);
		color: color-mix(in srgb, currentColor 82%, transparent);
	}
	.logbook-markdown :global(code) {
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.92em;
		padding: 0.1em 0.3em;
		background: rgb(var(--color-surface-500) / 0.14);
	}
	.logbook-markdown :global(pre) {
		margin: 0.5em 0;
		padding: 0.6em 0.75em;
		overflow-x: auto;
		background: rgb(var(--color-surface-500) / 0.1);
		border: 1px solid rgb(var(--color-surface-500) / 0.25);
	}
	.logbook-markdown :global(pre code) {
		padding: 0;
		background: transparent;
		font-size: 0.92em;
		white-space: pre;
	}
	.logbook-markdown :global(table) {
		margin: 0.5em 0;
		border-collapse: collapse;
		display: block;
		overflow-x: auto;
		max-width: 100%;
	}
	.logbook-markdown :global(th),
	.logbook-markdown :global(td) {
		border: 1px solid rgb(var(--color-surface-500) / 0.3);
		padding: 0.3em 0.6em;
	}
	.logbook-markdown :global(th) {
		font-weight: 700;
		background: rgb(var(--color-surface-500) / 0.1);
	}
	.logbook-markdown :global(hr) {
		border: 0;
		border-top: 1px solid rgb(var(--color-surface-500) / 0.3);
		margin: 0.75em 0;
	}
	.logbook-markdown :global(a[data-external-link]) {
		color: rgb(var(--color-primary-700));
		text-decoration: underline;
		text-underline-offset: 0.15em;
		cursor: pointer;
	}
	:global(html.dark) .logbook-markdown :global(a[data-external-link]) {
		color: rgb(var(--color-primary-400));
	}
	.logbook-markdown :global(.md-remote-image) {
		display: inline-block;
		padding: 0.05em 0.4em;
		border: 1px dashed rgb(var(--color-surface-500) / 0.45);
		text-decoration: none;
	}
	.logbook-markdown :global(.md-remote-image:hover) {
		text-decoration: underline;
	}
	.logbook-markdown :global(.md-blocked-image),
	.logbook-markdown :global(.md-blocked-link) {
		color: color-mix(in srgb, currentColor 65%, transparent);
	}
	.logbook-markdown :global(.md-artifact-image-wrap) {
		display: inline-flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0.35em 0;
		max-width: 100%;
		vertical-align: top;
	}
	.logbook-markdown :global(.md-artifact-image-btn) {
		display: block;
		padding: 0;
		border: 1px solid rgb(var(--color-surface-500) / 0.3);
		background: rgb(var(--color-surface-500) / 0.06);
		cursor: zoom-in;
		max-width: 100%;
		transition:
			border-color 120ms ease,
			background-color 120ms ease;
	}
	.logbook-markdown :global(.md-artifact-image-btn:hover),
	.logbook-markdown :global(.md-artifact-image-btn:focus-visible) {
		border-color: rgb(var(--color-primary-500) / 0.7);
		background: rgb(var(--color-primary-500) / 0.12);
	}
	.logbook-markdown :global(.md-artifact-image) {
		display: block;
		max-width: 100%;
		max-height: 18rem;
		object-fit: contain;
	}
	.logbook-markdown :global(.md-artifact-caption) {
		font-size: 0.85em;
		color: color-mix(in srgb, currentColor 65%, transparent);
	}
	.logbook-markdown :global(.md-artifact-image-loading),
	.logbook-markdown :global(.md-artifact-image-error) {
		padding: 0.25em 0.55em;
		border: 1px solid rgb(var(--color-surface-500) / 0.3);
		background: rgb(var(--color-surface-500) / 0.08);
		font-size: 0.9em;
		color: color-mix(in srgb, currentColor 70%, transparent);
	}
	.logbook-markdown :global(.md-artifact-link) {
		display: inline-flex;
		align-items: center;
		gap: 0.25em;
		padding: 0.05em 0.45em;
		border: 1px solid rgb(var(--color-primary-500) / 0.45);
		background: rgb(var(--color-primary-500) / 0.1);
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.logbook-markdown :global(.md-artifact-link:hover) {
		background: rgb(var(--color-primary-500) / 0.2);
	}
	.logbook-markdown :global(.md-artifact-missing) {
		display: inline-flex;
		align-items: center;
		padding: 0.05em 0.45em;
		border: 1px dashed rgb(var(--color-warning-500) / 0.7);
		background: rgb(var(--color-warning-500) / 0.1);
		color: rgb(var(--color-warning-800));
		font-size: 0.9em;
	}
	:global(html.dark) .logbook-markdown :global(.md-artifact-missing) {
		color: rgb(var(--color-warning-400));
	}
</style>
