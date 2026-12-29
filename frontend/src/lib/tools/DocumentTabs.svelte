<script>
	// A tool page's tab strip over one toolDocuments collection: click a tab
	// to open it, double-click to rename, × to delete, + for a new one. A
	// document with Artifacts shows a paperclip; a failed save shows a quiet
	// inline reason with a Retry button. The page's own buttons (Insert,
	// Attach…) go in the default slot, on the right.
	import { Paperclip, Plus, X } from "lucide-svelte";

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
						class="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-500"
						title={doc.conflict ? "Conflict — needs resolution" : "Deleted on another client"}
						aria-label={doc.conflict ? "Conflict" : "Deleted on another client"}
					></span>
				{:else if doc.saveError}
					<span
						class="h-1.5 w-1.5 shrink-0 rounded-full bg-error-500"
						title={doc.saveError.message}
						aria-label={doc.saveError.message}
					></span>
				{/if}
				{#if hasArtifacts(doc)}
					<Paperclip size="11" class="opacity-60" aria-label="Has Artifacts" />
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
			class="flex max-w-full flex-wrap items-center gap-1.5 px-3 py-1 text-error-700 dark:text-error-300"
			role="status"
			aria-live="polite"
			data-testid="document-save-error"
		>
			<span class="h-1.5 w-1.5 shrink-0 rounded-full bg-error-500" aria-hidden="true"></span>
			<span
				class="min-w-0 truncate"
				title={saveError.message}
				data-testid="document-save-error-message">{saveError.message}</span
			>
			<button
				type="button"
				class="rounded-none border border-error-500/40 bg-error-500/10 px-1.5 py-0.5 text-xs font-medium text-error-700 hover:bg-error-500/20 disabled:opacity-50 dark:border-error-400/40 dark:bg-error-500/15 dark:text-error-200 dark:hover:bg-error-500/25 {focusRing}"
				disabled={Boolean(current?.saving)}
				data-testid="document-save-retry"
				on:click={() => onRetry(current.id)}
			>
				Retry
			</button>
		</div>
	{/if}
	<div class="flex shrink-0 items-center gap-2 px-3 py-1.5">
		<slot />
	</div>
</div>
