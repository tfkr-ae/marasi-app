<script>
	// Home's capture controls: the listener group (address, Stop/Start, Open
	// Project, New Project), Start Chrome with its profiles (not on a phone)
	// and Download Certificate, both left to the capture checklist while it
	// shows, and the Service log (unless Home docks it).
	// From 40rem up they form a row that wraps between controls, never inside
	// one, so none is clipped; below it they stack full-width, Open and New
	// Project sharing a row so the listener group fits. Every button is the
	// same height, in text-xs.
	import { createEventDispatcher, onMount } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Download, FolderOpen, FolderPlus, Play, ScrollText, Square } from "lucide-svelte";
	import { neutralVariant } from "../launchpad/format.js";
	import { COMPACT_QUERY } from "../platform.js";
	import { listenerEndpoint } from "../listenerInterfaces.js";
	import ChromeButton from "./ChromeButton.svelte";
	export let listener = { status: false, address: "", port: "" };
	export let listenerBusy = false;
	export let chromeProfiles = [];
	export let mobile = false;
	/** Offer the Service log button; Home hides it while it docks the log. */
	export let serviceLog = true;
	/** The capture checklist shows, with Start Chrome and the certificate. */
	export let checklist = false;
	const dispatch = createEventDispatcher();

	const compactQuery = typeof window !== "undefined" ? window.matchMedia(COMPACT_QUERY) : null;
	let compact = compactQuery?.matches ?? false;
	onMount(() => {
		const update = (e) => (compact = e.matches);
		compactQuery?.addEventListener("change", update);
		return () => compactQuery?.removeEventListener("change", update);
	});

	// One size for every button: the group's small padding, text-xs.
	const size = "btn btn-sm text-xs !px-3 !py-1.5 gap-1.5 whitespace-nowrap";
	$: neutral = `${size} ${neutralVariant($modeCurrent)}`;
	// Stacked, every button starts its icon and text at the same left edge.
	$: full = compact ? "w-full !justify-start" : "";
</script>

<div class={compact ? "w-full space-y-2" : "flex min-w-0 flex-wrap items-center gap-2"} data-testid="home-capture">
	<div class="btn-group btn-group-sm [&>button]:!text-xs [&>button]:!px-3 [&>button]:!py-1.5 {full} {$modeCurrent ? 'light-ghost-group' : 'variant-filled'}">
		<button type="button" class="{neutral} {compact ? 'flex-1 min-w-0 !justify-start' : ''}" title="Change listener" on:click={() => dispatch("editListener")}>
			<span class="truncate font-mono text-2xs" data-testid="home-listener"
				>{listener.status ? listenerEndpoint(listener) : "Listener off"}</span
			>
			<span class="flex w-2.5 h-2.5 shrink-0 rounded-full {listener.status ? 'bg-success-500' : 'bg-primary-500'}"></span>
		</button>
		<button
			type="button"
			class={neutral}
			data-testid="home-listener-toggle"
			disabled={listenerBusy}
			title={listener.status ? "Stop proxy listener" : "Start proxy listener"}
			aria-label={listener.status ? "Stop Listener" : "Start Listener"}
			on:click={() => dispatch("toggleListener")}
		>
			{#if listener.status}<Square size={14} /><span>Stop</span>{:else}<Play size={14} /><span>Start</span>{/if}
		</button>
		{#if !compact}
			<button type="button" class={neutral} title="Open Project" on:click={() => dispatch("openProject")}>
				<FolderOpen size={14} /><span>Open Project</span>
			</button>
			<button type="button" class={neutral} title="New Project" data-testid="home-new-project" on:click={() => dispatch("newProject")}>
				<FolderPlus size={14} /><span>New Project</span>
			</button>
		{/if}
	</div>
	{#if compact}
		<div class="btn-group btn-group-sm w-full [&>button]:!text-xs [&>button]:!px-3 [&>button]:!py-1.5 {$modeCurrent ? 'light-ghost-group' : 'variant-filled'}">
			<button type="button" class="{neutral} flex-1 min-w-0 !justify-start" title="Open Project" on:click={() => dispatch("openProject")}>
				<FolderOpen size={14} /><span>Open Project</span>
			</button>
			<button type="button" class="{neutral} flex-1 min-w-0 !justify-start" title="New Project" data-testid="home-new-project" on:click={() => dispatch("newProject")}>
				<FolderPlus size={14} /><span>New Project</span>
			</button>
		</div>
	{/if}
	{#if !checklist}
		{#if !mobile}
			<ChromeButton profiles={chromeProfiles} wide={compact} on:start={(e) => dispatch("startChrome", e.detail)} />
		{/if}
		<button type="button" class="{neutral} {full}" on:click={() => dispatch("downloadCertificate")}>
			<Download size={14} /><span>Download Certificate</span>
		</button>
	{/if}
	{#if serviceLog}
		<button type="button" class="{neutral} {full}" data-testid="home-service-log" on:click={() => dispatch("openServiceLog")}>
			<ScrollText size={14} /><span>Service log</span>
		</button>
	{/if}
</div>

<style>
	:global(.light-ghost-group .btn:hover) {
		background-color: rgb(var(--color-surface-400) / 0.25) !important;
	}
</style>
