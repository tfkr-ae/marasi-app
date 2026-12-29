<script>
	// Workshop → Rigs Live Preview:
	// Re-hosts the selected rig's single mounted InterfacePage / native web view
	// into this preview slot via `interfaceHost` (ADR 2026-12-29), releasing
	// immediately when switching tabs/rigs, leaving Workshop, when occluded by a
	// modal/drawer/mobile dock, or when the rig cannot be previewed.
	import { onDestroy } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { AlertTriangle, ExternalLink, Eye, EyeOff, Power, RotateCw, ShieldAlert } from "lucide-svelte";
	import { INTERFACES_OFF, interfacesSettingPath } from "../extensions/extensionText.js";
	import { interfaceHost } from "../extensions/interface/rehost.js";
	import { interfacePath } from "../extensions/interface/route.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { goToRoute } from "../navigation.js";
	import { extensionInterfaces } from "../../stores/extensionInterfacesStore.js";
	import { interfacesAllowed } from "../../stores/interfacesAllowedStore.js";
	import { createPreviewClaimController, resolvePreviewState } from "./livePreview.js";

	export let rig = null;
	export let sessionFiles = null;
	/** True only while Live Preview is the active visible pane (desktop Preview tab or phone Preview tab). */
	export let visible = false;
	/** True while a modal, Skeleton drawer, or mobile slide-over dock covers this pane. */
	export let occluded = false;
	export let onApprove = () => {};
	export let onEnable = () => {};

	let slotEl = null;
	const claimer = createPreviewClaimController(interfaceHost);

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: preview = resolvePreviewState({
		rig,
		sessionFiles,
		interfacesAllowed: $interfacesAllowed,
		extensionInterfaces: $extensionInterfaces,
		visible,
		occluded,
	});

	$: claimer.sync({
		rigId: rig?.id ?? null,
		element: preview.kind === "ready" ? slotEl : null,
		claimable: preview.claimable,
	});

	onDestroy(() => claimer.destroy());

	/** Reloads the single running InterfacePage cleanly. */
	export function reload() {
		if (rig?.id && preview.kind === "ready") {
			interfaceHost.requestReload(rig.id);
		}
	}
</script>

<div class="live-preview flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="workshop-live-preview">
	{#if preview.kind === "ready"}
		<div class="flex min-h-[2rem] flex-none items-center justify-between gap-2 border-b border-surface-500/20 bg-surface-100 px-3 dark:bg-surface-800">
			<div class="flex min-w-0 items-center gap-2">
				<span class="h-2 w-2 flex-none rounded-full bg-success-500" aria-hidden="true"></span>
				<span class="truncate text-3xs font-bold uppercase tracking-wider text-dim-70">Live Preview</span>
				<span class="hidden flex-none bg-surface-500/15 px-1.5 py-0.5 text-3xs font-semibold text-dim-70 sm:inline-block">
					Re-hosted
				</span>
			</div>
			<div class="flex flex-none items-center gap-1">
				<button
					type="button"
					class="preview-bar-btn inline-flex h-6 items-center gap-1 px-2 text-2xs text-dim-70 hover:bg-surface-500/15 hover:text-current"
					title="Reload Live Preview (⌘R)"
					data-testid="workshop-preview-reload"
					on:click={reload}
				>
					<RotateCw size={12} aria-hidden="true" />
					<span>Reload</span>
				</button>
				{#if preview.canOpenFullPage}
					<button
						type="button"
						class="preview-bar-btn inline-flex h-6 items-center gap-1 px-2 text-2xs text-dim-70 hover:bg-surface-500/15 hover:text-current"
						title="Open rig interface on its full rail page"
						data-testid="workshop-preview-open-full"
						on:click={() => goToRoute(interfacePath(rig.id))}
					>
						<ExternalLink size={12} aria-hidden="true" />
						<span>Full page</span>
					</button>
				{/if}
			</div>
		</div>
		<!-- Native web view / InterfacePage re-host target -->
		<div
			bind:this={slotEl}
			class="relative min-h-0 flex-1 overflow-hidden bg-surface-50 dark:bg-surface-900"
			data-testid="workshop-preview-slot"
			data-preview-rig={rig.id}
		>
			{#if !preview.canOpenFullPage}
				<div class="flex h-full items-center justify-center p-4 text-xs text-dim-60" role="status">
					Opening interface…
				</div>
			{/if}
		</div>
	{:else if preview.kind === "interfaces-off"}
		<div class="flex h-full min-h-0 flex-col items-center justify-center gap-3 overflow-y-auto overscroll-contain p-6 text-center text-xs" data-testid="workshop-preview-interfaces-off">
			<EyeOff size={20} class="text-dim-50" aria-hidden="true" />
			<p class="font-bold">Rig {INTERFACES_OFF.toLowerCase()}</p>
			<p class="max-w-sm text-dim-60">
				Turn on <span class="font-semibold">Settings &rarr; Rigging &rarr; Rig interfaces</span> to preview HTML.
			</p>
			<button
				type="button"
				class="btn btn-sm {primary}"
				data-testid="workshop-preview-open-settings"
				on:click={() => goToRoute(interfacesSettingPath)}
			>
				Open Settings
			</button>
		</div>
	{:else if preview.kind === "untrusted"}
		<div class="flex h-full min-h-0 flex-col items-center justify-center gap-3 overflow-y-auto overscroll-contain p-6 text-center text-xs" data-testid="workshop-preview-untrusted">
			<ShieldAlert size={20} class="text-warning-800 dark:text-warning-400" aria-hidden="true" />
			<p class="font-bold">Rig needs approval</p>
			<p class="max-w-sm text-dim-60">
				Approve to preview <span class="font-mono">{preview.ui?.ui}</span>.
			</p>
			<button type="button" class="btn btn-sm {primary}" on:click={onApprove}>
				Approve &amp; Run
			</button>
		</div>
	{:else if preview.kind === "disabled"}
		<div class="flex h-full min-h-0 flex-col items-center justify-center gap-3 overflow-y-auto overscroll-contain p-6 text-center text-xs" data-testid="workshop-preview-disabled">
			<Power size={20} class="text-dim-50" aria-hidden="true" />
			<p class="font-bold">Rig is off</p>
			<p class="max-w-sm text-dim-60">
				Enable <span class="font-semibold">{rig.name}</span> to preview <span class="font-mono">{preview.ui?.ui}</span>.
			</p>
			<button type="button" class="btn btn-sm {neutral}" on:click={onEnable}>
				Enable rig
			</button>
		</div>
	{:else if preview.kind === "error"}
		<div class="flex h-full min-h-0 flex-col items-center justify-center gap-2.5 overflow-y-auto overscroll-contain p-6 text-center text-xs" data-testid="workshop-preview-error">
			<AlertTriangle size={20} class="text-error-600 dark:text-error-400" aria-hidden="true" />
			<p class="font-bold">Rig has an error</p>
			{#if preview.detail}
				<p class="max-w-md break-words font-mono text-2xs text-error-600 dark:text-error-400">{preview.detail}</p>
			{/if}
			<p class="max-w-sm text-dim-60">
				Fix and Save &amp; Reload to preview.
			</p>
		</div>
	{:else if preview.kind === "invalid-interface"}
		<div class="flex h-full min-h-0 flex-col items-center justify-center gap-2.5 overflow-y-auto overscroll-contain p-6 text-center text-xs" data-testid="workshop-preview-invalid">
			<AlertTriangle size={20} class="text-warning-800 dark:text-warning-400" aria-hidden="true" />
			<p class="font-bold">Invalid Rig interface</p>
			<p class="max-w-sm break-words font-mono text-2xs text-dim-70">{preview.detail}</p>
		</div>
	{:else}
		<div class="flex h-full min-h-0 flex-col items-center justify-center gap-2.5 overflow-y-auto overscroll-contain p-6 text-center text-xs" data-testid="workshop-preview-empty">
			<Eye size={20} class="text-dim-50" aria-hidden="true" />
			<p class="font-bold">No Rig interface</p>
			<p class="max-w-sm text-dim-60">
				Declare <span class="font-mono">clients["marasi-app"].ui</span> in <span class="font-mono">manifest.json</span>.
			</p>
		</div>
	{/if}
</div>

<style>
	:global(html.mobile) .preview-bar-btn {
		min-height: 2.25rem;
		padding-left: 0.625rem;
		padding-right: 0.625rem;
	}
</style>
