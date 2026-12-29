<script>
	// A tool page's tab strip over one toolDocuments collection: click a tab
	// to open it, double-click to rename, × to delete, + for a new one. A
	// document with Artifacts shows a paperclip; a failed save shows a quiet
	// inline reason with a Retry button. The page's own buttons (Insert,
	// Attach…) go in the default slot, on the right.
	import { AlertCircle, AlertTriangle, Paperclip, Plus, X } from "lucide-svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { neutralVariant } from "../launchpad/format.js";

	/** A toolDocuments collection (toolDocuments.js). */
	export let documents;
	/** "drawing" or "recipe", for titles. */
	export let noun;
	export let onRename = (_id) => {};
	export let onDelete = (_id) => {};
	export let onRetry = (id) => documents.retrySave?.(id);

	const hasArtifacts = (doc) => Object.keys(doc.attached ?? {}).length > 0;
	const focusRing =
		"focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-500";

	$: current = $documents.items.find((d) => d.id === $documents.openId) ?? $documents.items[0];
	$: saveError = current && !current.conflict && !current.detached ? current.saveError : null;
</script>

<div
	class="flex flex-wrap items-stretch gap-px border-b border-surface-500/20 bg-surface-100 dark:bg-surface-900 text-xs"
	data-testid="document-tabs"
>
	<div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" role="tablist">
		{#each $documents.items as doc (doc.clientKey ?? doc.id)}
			{@const open = doc.id === $documents.openId}
			<div
				class="group flex shrink-0 items-center gap-1 pl-3 pr-1 {open
					? 'bg-surface-50 dark:bg-surface-800 font-semibold'
					: 'opacity-70 hover:opacity-100'}"
				data-testid="document-tab"
			>
				<button
					type="button"
					role="tab"
					aria-selected={open}
					class="py-1.5 whitespace-nowrap {focusRing}"
					title="Double-click to rename"
					on:click={() => documents.open(doc.id)}
					on:dblclick={() => {
						documents.open(doc.id);
						onRename(doc.id);
					}}>{doc.name}</button
				>
				{#if doc.conflict || doc.detached}
					<span
						class="inline-flex shrink-0 items-center text-warning-500"
						title={doc.conflict ? "Conflict — needs resolution" : "Deleted on another client"}
					>
						<AlertTriangle size="12" aria-hidden="true" />
						<span class="sr-only">{doc.conflict ? "Conflict — needs resolution" : "Deleted on another client"}</span>
					</span>
				{:else if doc.saveError}
					<span class="inline-flex shrink-0 items-center text-error-500" title={doc.saveError.message}>
						<AlertCircle size="12" aria-hidden="true" />
						<span class="sr-only">{doc.saveError.message}</span>
					</span>
				{/if}
				{#if hasArtifacts(doc)}
					<span class="inline-flex shrink-0 items-center text-dim-60" title="Has Artifacts">
						<Paperclip size="11" aria-hidden="true" />
						<span class="sr-only">Has Artifacts</span>
					</span>
				{/if}
				<button
					type="button"
					class="btn-icon btn-icon-sm h-5 w-5 opacity-50 {focusRing}"
					title="Delete {noun}"
					aria-label="Delete {doc.name}"
					on:click={() => onDelete(doc.id)}><X size="12" /></button
				>
			</div>
		{/each}
		<button
			type="button"
			class="btn-icon btn-icon-sm self-center opacity-70 {focusRing}"
			title="New {noun}"
			aria-label="New {noun}"
			data-testid="document-new"
			on:click={() => documents.create()}><Plus size="14" /></button
		>
	</div>
	{#if saveError}
		<div
			class="flex min-w-0 max-w-full items-center gap-1.5 px-3 py-1 text-error-700 dark:text-error-300"
			data-testid="document-save-error"
		>
			<AlertCircle size="12" class="shrink-0 text-error-500" aria-hidden="true" />
			<span
				class="min-w-0 truncate"
				role="status"
				aria-live="polite"
				title={saveError.message}
				data-testid="document-save-error-message">{saveError.message}</span
			>
			<button
				type="button"
				class="btn btn-sm shrink-0 rounded-none py-0.5 {neutralVariant($modeCurrent)} {focusRing}"
				disabled={Boolean(current?.saving)}
				aria-busy={Boolean(current?.saving)}
				data-testid="document-save-retry"
				on:click={() => onRetry(current.id)}
			>
				{current?.saving ? "Retrying…" : "Retry"}
			</button>
		</div>
	{/if}
	<div class="flex shrink-0 items-center gap-2 px-3 py-1.5">
		<slot />
	</div>
</div>
