<script>
	// Settings → Protobuf Schemas: the open project's protobuf schemas
	// (GLOSSARY) and one schema's detail, which replaces the list. The state
	// and actions are protoSchemaStore's; this only draws them. `open` is the
	// schema whose detail shows, and `adding` whether the add pane
	// (ProtoSchemaAdd) shows. Settings binds both, and its Back link and right
	// swipe call back(), which closes them before Settings leaves the section;
	// `backTo` names where that Back link goes meanwhile. At phone width
	// Settings' Back link is the only one: the section's own hide.
	import { onDestroy, onMount } from "svelte";
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { ArrowRight, ChevronLeft, Plus, Trash2 } from "lucide-svelte";
	import { addedText, callType, protoSchemaStore, SOURCE_LABELS } from "../../stores/protoSchemaStore.js";
	import { loadedProject } from "../../stores/projectStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { plural } from "../ledger/counts.js";
	import { toastDone } from "../toasts.js";
	import ProtoSchemaAdd from "./ProtoSchemaAdd.svelte";
	import ProtoCoverage from "./ProtoCoverage.svelte";
	import ProtoSchemaRow from "./ProtoSchemaRow.svelte";

	/** The name of the schema whose detail shows, or null for the list. */
	export let open = null;
	/** Whether the add pane shows. */
	export let adding = false;
	/** Where one step back goes: "Schemas" from the add pane or a detail, else null (out of the section). */
	export let backTo = null;
	$: backTo = adding || open !== null ? "Schemas" : null;

	/** One step back: closes the add pane, else the detail. Returns false when there is neither. */
	export function back() {
		if (adding) adding = false;
		else if (open !== null) open = null;
		else return false;
		return true;
	}

	const toastStore = getToastStore();
	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);

	onMount(() => {
		protoSchemaStore.load();
	});
	onDestroy(() => {
		protoSchemaStore.leave();
	});

	$: state = $protoSchemaStore;
	$: current = open === null ? null : state.schemas.find((schema) => schema.name === open) ?? null;
	// A schema deleted elsewhere (the CLI, another client) closes its detail.
	$: closeIfGone(state);
	function closeIfGone({ status, schemas }) {
		if (open !== null && status === "ready" && !schemas.some((schema) => schema.name === open)) open = null;
	}
	let showMessages = false;
	$: if (open === null) showMessages = false;

	// The message type's own name; the full name shows on hover.
	const short = (type) => type.split(".").pop();
	const added = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

	// The new schema opens in its detail.
	function onAdded({ detail }) {
		adding = false;
		open = detail.name;
		toastDone(toastStore, addedText(detail));
	}

	async function remove(name) {
		if (await protoSchemaStore.remove(name)) {
			open = null;
			toastDone(toastStore, `Deleted ${name}`);
		}
	}
</script>

<div class="proto-schemas" data-testid="proto-schemas">
	{#if adding}
		<ProtoSchemaAdd on:back={back} on:added={onAdded} />
	{:else if current}
		<button type="button" class="proto-back mb-2 flex items-center gap-1 text-xs text-primary-500" on:click={back}>
			<ChevronLeft size={16} />Schemas
		</button>
		<div class="proto-detail-head flex flex-wrap items-start justify-between gap-2" data-testid="proto-schema-detail">
			<div class="min-w-0">
				<h3 class="break-all font-mono text-sm font-bold">{current.name}</h3>
				<p class="text-2xs opacity-70">
					{SOURCE_LABELS[current.source] ?? current.source}{#if current.origin}{" · "}<span class="break-all font-mono">{current.origin}</span>{/if}
					· added {added(current.addedAt)}
				</p>
			</div>
			<button
				type="button"
				class="btn btn-sm shrink-0 gap-1 {neutral}"
				disabled={state.pending[current.name]}
				on:click={() => remove(current.name)}><Trash2 size={14} />Delete</button
			>
		</div>
		{#if state.errors[current.name]}
			<p class="mt-2 text-xs text-error-500">{state.errors[current.name].message}</p>
		{/if}
		{#each current.services as service (service.name)}
			<section class="mt-4">
				<h4 class="break-all font-mono text-2xs font-bold opacity-80">{service.name}</h4>
				<ul class="mt-1 divide-y divide-surface-300 border-y border-surface-300 dark:divide-surface-600 dark:border-surface-600">
					{#each service.methods as method (method.path)}
						<li class="proto-method" title={method.path}>
							<span class="break-all font-mono text-xs">{method.name}</span>
							<span class="badge variant-soft px-1.5 py-0.5 text-3xs">{callType(method)}</span>
							<span class="proto-io font-mono text-2xs opacity-80">
								<span title={method.input}>{short(method.input)}</span><ArrowRight size={12} class="shrink-0" /><span
									title={method.output}>{short(method.output)}</span
								>
							</span>
						</li>
					{/each}
				</ul>
			</section>
		{:else}
			<p class="mt-4 text-xs opacity-70">No services.</p>
		{/each}
		{#if current.messages.length}
			<button type="button" class="mt-4 text-xs text-primary-500" aria-expanded={showMessages} on:click={() => (showMessages = !showMessages)}>
				{showMessages ? "Hide" : "Show"}
				{plural(current.messages.length, "message type")}
			</button>
			{#if showMessages}
				<ul class="proto-messages mt-1 font-mono text-2xs opacity-80">
					{#each current.messages as message}<li class="break-all">{message}</li>{/each}
				</ul>
			{/if}
		{/if}
	{:else}
		<div class="flex items-start justify-between gap-2">
			<h3 class="min-w-0 text-sm font-bold">
				Protobuf Schemas{#if $loadedProject?.name}<span class="font-normal opacity-70">{" · "}{$loadedProject.name}</span>{/if}
			</h3>
			{#if state.status === "ready"}
				<button type="button" class="btn btn-sm shrink-0 gap-1 {primary}" data-testid="proto-schema-add-open" on:click={() => (adding = true)}
					><Plus size={14} />Add schema</button
				>
			{/if}
		</div>
		<p class="mb-4 text-xs opacity-70">gRPC messages read by field name when a schema defines their method.</p>
		{#if state.status === "loading"}
			<p class="text-xs opacity-60">Loading…</p>
		{:else if state.status === "no-project"}
			<p class="text-xs opacity-70" data-testid="proto-schemas-no-project">No project is open.</p>
		{:else if state.status === "unsupported"}
			<p class="text-xs opacity-70" data-testid="proto-schemas-unsupported">
				This Marasi has no schema support. Update it to use schemas.
			</p>
		{:else if state.status === "error"}
			<p class="text-xs text-error-500">{state.error?.message}</p>
			<button type="button" class="btn btn-sm mt-2 {primary}" on:click={() => protoSchemaStore.load()}>Retry</button>
		{:else if state.coverageStatus === "ready"}
			<ProtoCoverage
				coverage={state.coverage}
				schemas={state.schemas}
				unusedSchemas={state.unusedSchemas}
				pending={state.pending}
				errors={state.errors}
				fetchForOrigin={protoSchemaStore.fetchForOrigin}
				addFilesForOrigin={protoSchemaStore.addFilesForOrigin}
				on:open={(event) => (open = event.detail)}
				on:added={(event) => toastDone(toastStore, addedText(event.detail))}
			/>
		{:else if state.coverageStatus === "loading"}
			<p class="text-xs opacity-60">Loading…</p>
		{:else}
			{#if state.coverageStatus === "unsupported"}
				<p class="mb-3 text-xs opacity-70" data-testid="proto-coverage-unsupported">
					Update Marasi to see which methods read by field name.
				</p>
			{:else}
				<p class="mb-3 text-xs text-error-500" data-testid="proto-coverage-error">
					Couldn't read coverage: {state.coverageError?.message}
				</p>
			{/if}
			<ul class="border-y border-surface-300 dark:border-surface-600" data-testid="proto-schema-list">
				{#each state.schemas as schema (schema.name)}
					<ProtoSchemaRow {schema} on:click={() => (open = schema.name)} />
				{:else}
					<li class="py-6 text-center text-xs opacity-70">No schemas. gRPC messages show by field number.</li>
				{/each}
			</ul>
		{/if}
	{/if}
</div>

<style>
	.proto-method {
		display: grid;
		grid-template-columns: minmax(8rem, auto) auto 1fr;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem 0;
	}
	.proto-io {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		justify-self: end;
		min-width: 0;
		flex-wrap: wrap;
	}
	.proto-messages {
		columns: 16rem;
	}
	/* Phone width: the message types drop under the method, and Settings'
	   own Back link (+page.svelte, .settings-back) steps back instead of
	   this one. */
	@media (max-width: 40rem) {
		:global(html.mobile) .proto-back {
			display: none;
		}
		.proto-method {
			grid-template-columns: 1fr auto;
			gap: 0.25rem 0.75rem;
		}
		.proto-io {
			grid-column: 1 / -1;
			justify-self: start;
		}
	}
</style>
