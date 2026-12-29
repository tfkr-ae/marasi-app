<script>
	// Workshop → Rigs Route Tester:
	// Reuses `extensionRoutes` (`stores/extensionRoutesStore.js` -> `POST /rigs/{id}/fn/{name}`)
	// and `MessageEditor` in a compact vertical split suited to the Workshop workbench
	// pane (and narrow mobile screens), with JSON validation + Prettify, HTTP/RPC status,
	// latency, and formatted JSON responses.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { LoaderCircle, Lock, Play, Sparkles } from "lucide-svelte";
	import { extensionRoutes } from "../../stores/extensionRoutesStore.js";
	import { primaryVariant, statusClass } from "../launchpad/format.js";
	import MessageEditor from "../messages/MessageEditor.svelte";
	import { prettifyRouteInput, routeResultMeta } from "./routeTester.js";

	export let rig;

	$: ({ routes, route, input, invalid, result, calling, blocked } = $extensionRoutes.of(rig));
	$: meta = routeResultMeta(result);

	function callRoute() {
		extensionRoutes.call(rig);
	}

	function prettifyInput() {
		if (!route) return;
		const formatted = prettifyRouteInput(input);
		if (formatted.ok && formatted.text !== input) {
			extensionRoutes.edit(rig.id, route.name, formatted.text);
		}
	}
</script>

{#if route}
	<div class="route-tester flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="workshop-route-tester">
		<!-- Route picker + Call bar -->
		<div class="flex flex-none flex-wrap items-center gap-2 border-b border-surface-500/30 bg-surface-50 px-3 py-1.5 text-xs dark:bg-surface-900">
			<select
				name="route"
				class="route-select select field-focus h-7 !w-auto min-w-[8rem] max-w-full flex-1 border-0 py-0.5 font-mono text-2xs ring-0 focus:border-0 focus:ring-0 sm:max-w-[14rem]"
				aria-label="Route"
				title={route.name}
				value={route.name}
				data-testid="workshop-route-select"
				on:change={(event) => extensionRoutes.pick(rig.id, event.currentTarget.value)}
			>
				{#each routes as item (item.name)}
					<option value={item.name}>{item.name}{item.readonly ? " (readonly)" : ""}</option>
				{/each}
			</select>
			{#if route.readonly}
				<span class="flex flex-none items-center gap-1 text-3xs text-dim-60" title="Read-only route">
					<Lock size={11} aria-hidden="true" />Read only
				</span>
			{/if}
			{#if route.description}
				<span class="min-w-0 flex-1 truncate text-2xs text-dim-70" title={route.description}>{route.description}</span>
			{:else}
				<span class="min-w-0 flex-1"></span>
			{/if}
			<button
				type="button"
				class="route-action-btn btn btn-sm h-7 flex-none px-2.5 text-xs {primaryVariant($modeCurrent)}"
				disabled={Boolean(blocked)}
				title={blocked || "Call route"}
				data-testid="workshop-route-call"
				on:click={callRoute}
			>
				{#if calling}
					<LoaderCircle size={13} class="mr-1 animate-spin" aria-hidden="true" />
					Calling…
				{:else}
					<Play size={12} class="mr-1" aria-hidden="true" />
					Call
				{/if}
			</button>
		</div>

		<!-- Stacked Input (top) & Response (bottom) -->
		<div class="flex min-h-0 flex-1 flex-col overflow-hidden">
			<section class="flex h-[42%] min-h-[7rem] flex-none flex-col border-b border-surface-500/30" aria-label="Route JSON input">
				<div class="flex min-h-[1.75rem] flex-none items-center justify-between gap-2 border-b border-surface-500/20 bg-surface-100 pl-3 pr-1 dark:bg-surface-800">
					<span class="text-3xs font-bold uppercase tracking-wider text-dim-60">JSON Input</span>
					<div class="flex items-center gap-2">
						{#if invalid}
							<span class="text-3xs font-semibold text-error-600 dark:text-error-400" role="alert" data-testid="workshop-route-invalid">Not valid JSON</span>
						{:else}
							<span class="text-3xs text-dim-50">JSON</span>
						{/if}
						<button
							type="button"
							class="route-bar-btn inline-flex h-6 items-center gap-1 px-1.5 text-2xs text-dim-70 hover:bg-primary-500/10 hover:text-current disabled:cursor-not-allowed disabled:text-dim-40"
							disabled={invalid}
							title="Prettify JSON input"
							aria-label="Prettify JSON input"
							data-testid="workshop-route-prettify"
							on:click={prettifyInput}
						>
							<Sparkles size={12} aria-hidden="true" />
							<span>Prettify</span>
						</button>
					</div>
				</div>
				<div class="min-h-0 flex-1 overflow-auto overscroll-contain dark:bg-[#282c34]">
					<MessageEditor
						id="workshop-route-input:{rig.id}:{route.name}"
						findKey="workshop:route-input"
						value={input}
						language="json"
						wrap
						on:change={(event) => extensionRoutes.edit(rig.id, route.name, event.detail)}
					/>
				</div>
			</section>

			<section class="flex min-h-0 flex-1 flex-col" aria-label="Route response">
				<div class="flex h-7 flex-none items-center justify-between gap-2 border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
					<span class="text-3xs font-bold uppercase tracking-wider text-dim-60">Response</span>
					{#if meta}
						<span class="font-mono text-2xs tabular-nums" data-testid="workshop-route-status">
							{#if meta.status}
								<span class={statusClass(meta.status)}>{meta.status}</span>
								<span class="mx-1 text-dim-60">·</span>
							{/if}
							<span class="text-dim-60">{meta.latency}</span>
						</span>
					{/if}
				</div>
				<div class="min-h-0 flex-1 overflow-auto overscroll-contain dark:bg-[#282c34]" aria-live="polite">
					{#if result?.ok}
						<MessageEditor
							id="workshop-route-result:{rig.id}:{route.name}"
							findKey="workshop:route-result"
							value={result.text}
							language="json"
							wrap
							readonly
						/>
					{:else if result}
						<div class="select-text space-y-1 p-3 text-xs" data-testid="workshop-route-error">
							{#if result.code}
								<p class="break-words font-mono font-semibold text-error-600 dark:text-error-400">{result.code}</p>
							{/if}
							{#if result.message}
								<p class="whitespace-pre-wrap break-words">{result.message}</p>
							{/if}
						</div>
					{:else}
						<p class="p-3 text-xs text-dim-60">
							{calling ? "Calling…" : rig.status === "enabled" ? "No result yet" : "Rig is off"}
						</p>
					{/if}
				</div>
			</section>
		</div>
	</div>
{:else if rig?.index !== undefined}
	<div class="flex h-full min-h-0 flex-col items-center justify-center gap-2 overflow-y-auto overscroll-contain p-6 text-center text-xs" data-testid="workshop-route-empty">
		<p class="font-bold">No routes exported</p>
		<p class="max-w-sm text-dim-60">
			Export routes in <span class="font-mono">routes.lua</span>, then Save &amp; Reload.
		</p>
	</div>
{:else}
	<p class="p-4 text-xs text-dim-60">Loading routes…</p>
{/if}

<style>
	:global(html.mobile) .route-select,
	:global(html.mobile) .route-action-btn,
	:global(html.mobile) .route-bar-btn {
		min-height: 2.25rem;
	}
</style>
