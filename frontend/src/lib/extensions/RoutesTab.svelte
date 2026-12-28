<script>
	// The selected extension's Extension routes: pick one, edit its JSON input
	// and call it, with the result beside the input (tabs at phone width).
	// State lives in stores/createExtensionRoutes.js.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { LoaderCircle, Lock, Play } from "lucide-svelte";
	import { extensionRoutes } from "../../stores/extensionRoutesStore.js";
	import PaneTabs from "../components/PaneTabs.svelte";
	import { durationText, primaryVariant, statusClass } from "../launchpad/format.js";
	import MessageEditor from "../messages/MessageEditor.svelte";
	import { phoneWidth } from "../platform.js";

	export let ext;

	let pane = "input";

	$: ({ routes, route, input, invalid, result, calling, blocked } = $extensionRoutes.of(ext));

	function call() {
		pane = "result";
		extensionRoutes.call(ext);
	}

	const head = "flex h-7 flex-none items-center justify-between border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900";
	const body = "min-h-0 flex-1 overflow-auto dark:bg-[#282c34]";
</script>

{#if route}
	<div class="flex h-full min-h-0 flex-col" data-testid="extension-routes">
		<div class="flex flex-none flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-surface-500/30 px-4 py-2 text-xs">
			<select
				class="select field-focus h-8 border-0 py-1 font-mono text-xs ring-0 focus:border-0 focus:ring-0 {$phoneWidth ? '!w-auto min-w-0 flex-1' : 'w-56 flex-none'}"
				aria-label="Route"
				title={route.name}
				value={route.name}
				on:change={(event) => extensionRoutes.pick(ext.id, event.currentTarget.value)}
			>
				{#each routes as { name } (name)}<option value={name}>{name}</option>{/each}
			</select>
			<span class="min-w-0 text-dim-70 {$phoneWidth ? 'order-last w-full break-words' : 'flex-1 truncate'}" class:hidden={$phoneWidth && !route.description} title={route.description}>{route.description}</span>
			{#if route.readonly}
				<span class="flex flex-none items-center gap-1 text-2xs text-dim-60"><Lock size={11} aria-hidden="true" />Read only</span>
			{/if}
			<button type="button" class="btn btn-sm h-8 flex-none {primaryVariant($modeCurrent)}" disabled={Boolean(blocked)} title={blocked || "Call"} on:click={call}>
				{#if calling}<LoaderCircle size={14} class="mr-1 animate-spin" aria-hidden="true" />{:else}<Play size={14} class="mr-1" aria-hidden="true" />{/if}Call
			</button>
		</div>
		<PaneTabs tabs={[{ id: "input", label: "Input", invalid }, { id: "result", label: "Result" }]} bind:active={pane} />
		<div class="flex min-h-0 flex-1">
			<section class="flex min-w-0 flex-1 flex-col border-r border-surface-500/30" class:pane-off={pane !== "input"} aria-label="Input">
				<div class={head}>
					<span class="font-semibold">Input</span>
					{#if invalid}<span class="text-2xs text-error-500">Not valid JSON</span>{:else}<span class="text-2xs text-dim-60">JSON</span>{/if}
				</div>
				<div class={body}>
					<MessageEditor
						id="route-input:{ext.id}:{route.name}"
						findKey="extensions:input"
						value={input}
						language="json"
						wrap
						on:change={(event) => extensionRoutes.edit(ext.id, route.name, event.detail)}
					/>
				</div>
			</section>
			<section class="flex min-w-0 flex-1 flex-col" class:pane-off={pane !== "result"} aria-label="Result">
				<div class={head}>
					<span class="font-semibold">Result</span>
					{#if result}
						<span class="font-mono text-2xs" data-testid="route-status">{#if result.status}<span class={statusClass(result.status)}>{result.status}</span><span class="mx-1 text-dim-60">·</span>{/if}<span class="text-dim-60">{durationText(result.ms)}</span></span>
					{/if}
				</div>
				<div class={body} aria-live="polite">
					{#if result?.ok}
						<MessageEditor id="route-result:{ext.id}:{route.name}" findKey="extensions:result" value={result.text} language="json" wrap readonly />
					{:else if result}
						<div class="select-text space-y-1 p-3 text-xs" data-testid="route-error">
							{#if result.code}<p class="break-words font-mono font-semibold text-error-600 dark:text-error-400">{result.code}</p>{/if}
							{#if result.message}<p class="whitespace-pre-wrap break-words">{result.message}</p>{/if}
						</div>
					{:else}
						<p class="p-3 text-xs text-dim-60">{calling ? "Calling…" : ext.status === "enabled" ? "No result yet" : "Not running"}</p>
					{/if}
				</div>
			</section>
		</div>
	</div>
{:else if ext.index !== undefined}
	<p class="px-4 py-3 text-xs text-dim-60">No routes</p>
{/if}
