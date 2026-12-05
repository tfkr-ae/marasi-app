<script>
	// Settings → Protobuf Schemas, coverage: how many of the gRPC methods in
	// the Ledger read by field name, one card per origin (port included) with
	// each method's calls and matching schema, then the schemas no listed
	// method uses. Draws protoSchemaStore's `coverage` and `unusedSchemas`;
	// tapping a schema dispatches `open` with its name.
	//
	// A card with a method that has no schema offers its fixes: Fetch by
	// reflection (only the origin) and .proto files (named after its host).
	// Both are disabled while that card's fix runs, a refusal shows on the
	// card, and a fix that works dispatches `added` with `{ name, change }`.
	import { createEventDispatcher } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { ChevronRight, CircleCheck, CircleDashed, Radio, Upload } from "lucide-svelte";
	import { protoSchemaStore, SOURCE_LABELS } from "../../stores/protoSchemaStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { readProtoFiles } from "./protoFiles.js";

	/** `{ covered, total, origins: [{ origin, methods: [{ path, calls, schema }], missing }] }` */
	export let coverage;
	/** The schemas, for the unused list's source and method count. */
	export let schemas = [];
	/** The names of the schemas no listed method matches. */
	export let unusedSchemas = [];
	/** The store's actions under way and refusals, keyed by origin for a card. */
	export let pending = {};
	export let errors = {};

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);

	// A pick with no .proto file in it, by origin: it never reaches Marasi.
	let readErrors = {};
	const setReadError = (origin, text) => {
		const next = { ...readErrors };
		if (text) next[origin] = text;
		else delete next[origin];
		readErrors = next;
	};

	// Marasi's message as is, except no reflection service, which suggests
	// the other fix.
	const refusalText = ({ code, message }) =>
		code === "no_reflection_service" ? "This origin has no reflection service. Try .proto files." : message;

	async function reflect(origin) {
		setReadError(origin, "");
		const answer = await protoSchemaStore.fetchForOrigin(origin);
		if (answer) dispatch("added", answer);
	}

	async function upload(origin, event) {
		const input = event.currentTarget;
		const chosen = [...(input.files ?? [])];
		input.value = "";
		if (!chosen.length) return;
		const files = await readProtoFiles(chosen);
		if (!files.length) {
			setReadError(origin, "No .proto files");
			return;
		}
		setReadError(origin, "");
		const answer = await protoSchemaStore.addFilesForOrigin(origin, files);
		if (answer) dispatch("added", answer);
	}

	const dispatch = createEventDispatcher();
	const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

	$: percent = coverage.total ? (coverage.covered / coverage.total) * 100 : 0;
	$: unused = unusedSchemas.map((name) => schemas.find((schema) => schema.name === name)).filter(Boolean);
</script>

<div class="proto-coverage" data-testid="proto-coverage">
	<div class="text-xs" data-testid="proto-coverage-line">
		<b class="text-sm">{coverage.covered}</b> of {coverage.total} gRPC methods in the Ledger read by field name
	</div>
	<div
		class="proto-bar"
		role="progressbar"
		aria-label="Methods read by field name"
		aria-valuemin="0"
		aria-valuemax={coverage.total}
		aria-valuenow={coverage.covered}
	>
		<div class="bg-primary-500" style="width: {percent}%"></div>
	</div>

	{#each coverage.origins as card (card.origin)}
		<section class="proto-origin" data-testid="proto-origin" data-origin={card.origin}>
			<header>
				<div class="min-w-0">
					<h4 class="break-all font-mono text-xs font-bold">{card.origin}</h4>
					<p class="text-2xs opacity-70">
						{card.missing ? `${plural(card.missing, "method")} without a schema` : "All read by field name"}
					</p>
				</div>
				<div class="proto-origin-actions">
					{#if card.missing}
						<button
							type="button"
							class="btn btn-sm gap-1 {primary}"
							disabled={pending[card.origin]}
							data-testid="proto-origin-fetch"
							on:click={() => reflect(card.origin)}><Radio size={14} />Fetch by reflection</button
						>
						<label
							class="btn btn-sm gap-1 {neutral}"
							class:proto-disabled={pending[card.origin]}
							aria-disabled={pending[card.origin] ? "true" : undefined}
							data-testid="proto-origin-files"
						>
							<Upload size={14} />.proto files
							<input
								type="file"
								class="hidden"
								multiple
								accept=".proto"
								disabled={pending[card.origin]}
								data-testid="proto-origin-files-input"
								on:change={(event) => upload(card.origin, event)}
							/>
						</label>
					{/if}
				</div>
			</header>
			{#if readErrors[card.origin]}
				<p class="proto-origin-error text-xs text-error-500" data-testid="proto-origin-error">{readErrors[card.origin]}</p>
			{:else if errors[card.origin]}
				<p
					class="proto-origin-error whitespace-pre-wrap break-words text-xs text-error-500"
					data-testid="proto-origin-error"
					data-code={errors[card.origin].code}
				>
					{refusalText(errors[card.origin])}
				</p>
			{/if}
			<ul>
				{#each card.methods as method (method.path)}
					<li class:off={!method.schema} data-testid="proto-method">
						{#if method.schema}
							<CircleCheck size={14} class="shrink-0 text-success-600" aria-label="Read by field name" />
						{:else}
							<CircleDashed size={14} class="shrink-0 opacity-50" aria-label="No schema" />
						{/if}
						<span class="proto-path font-mono text-2xs">{method.path}</span>
						<span class="proto-calls text-3xs opacity-60">{plural(method.calls, "call")}</span>
						{#if method.schema}
							<button
								type="button"
								class="proto-owner break-all font-mono text-2xs text-primary-500 hover:underline"
								on:click={() => dispatch("open", method.schema)}>{method.schema}</button
							>
						{:else}
							<span class="proto-owner text-2xs italic opacity-50">no schema</span>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{:else}
		<p class="mt-4 text-xs opacity-70" data-testid="proto-coverage-empty">No gRPC traffic in the Ledger yet.</p>
	{/each}

	{#if unused.length}
		<h4 class="mt-6 text-2xs font-bold opacity-70">Unused schemas</h4>
		<ul class="mt-1 border-y border-surface-300 dark:border-surface-600" data-testid="proto-unused">
			{#each unused as schema (schema.name)}
				<li class="border-b border-surface-300 last:border-b-0 dark:border-surface-600">
					<button
						type="button"
						class="flex w-full items-center gap-3 px-1 py-2 text-left hover:bg-surface-200 focus:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-surface-700"
						on:click={() => dispatch("open", schema.name)}
					>
						<span class="flex min-w-0 flex-1 flex-col">
							<span class="break-all font-mono text-xs">{schema.name}</span>
							<span class="text-2xs opacity-70"
								>{SOURCE_LABELS[schema.source] ?? schema.source} · {plural(schema.methodCount, "method")}</span
							>
						</span>
						<ChevronRight size={16} class="shrink-0 opacity-50" />
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.proto-bar {
		height: 6px;
		margin-top: 0.375rem;
		background: rgb(var(--color-surface-300));
	}
	:global(.dark) .proto-bar {
		background: rgb(var(--color-surface-600));
	}
	.proto-bar > div {
		height: 100%;
		transition: width 300ms;
	}
	.proto-origin {
		margin-top: 1.25rem;
		border: 1px solid rgb(var(--color-surface-300));
	}
	:global(.dark) .proto-origin {
		border-color: rgb(var(--color-surface-600));
	}
	.proto-origin header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.625rem 0.75rem;
		background: rgb(var(--color-surface-100));
	}
	:global(.dark) .proto-origin header {
		background: rgb(var(--color-surface-800));
	}
	.proto-origin-actions {
		display: flex;
		gap: 0.5rem;
		flex-shrink: 0;
	}
	.proto-origin-actions:empty {
		display: none;
	}
	.proto-origin-actions label {
		cursor: pointer;
	}
	.proto-origin-actions .proto-disabled {
		opacity: 0.5;
		pointer-events: none;
	}
	.proto-origin-error {
		padding: 0.5rem 0.75rem;
		border-top: 1px solid rgb(var(--color-surface-200));
	}
	:global(.dark) .proto-origin-error {
		border-color: rgb(var(--color-surface-700));
	}
	.proto-origin li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 9rem);
		align-items: center;
		gap: 0.75rem;
		padding: 0.4rem 0.75rem;
		border-top: 1px solid rgb(var(--color-surface-200));
	}
	:global(.dark) .proto-origin li {
		border-color: rgb(var(--color-surface-700));
	}
	.proto-path {
		overflow-wrap: anywhere;
	}
	.proto-owner {
		justify-self: end;
		text-align: right;
	}
	/* Phone width: the card header stacks, the call count drops, paths wrap. */
	@media (max-width: 40rem) {
		.proto-origin header {
			flex-direction: column;
			align-items: stretch;
			gap: 0.5rem;
		}
		.proto-origin-actions > :global(*) {
			flex: 1;
		}
		.proto-origin li {
			grid-template-columns: auto minmax(0, 1fr) auto;
			gap: 0.5rem;
		}
		.proto-calls {
			display: none;
		}
	}
</style>
