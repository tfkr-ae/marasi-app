<script>
	// The selected extension's title bar: its name, version and package, then
	// its status, on/off switch and Uninstall on one centre line. An extension
	// that waits for approval has no switch: approving starts it.
	import { getModalStore, getToastStore, modeCurrent, SlideToggle } from "@skeletonlabs/skeleton";
	import { Trash2 } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { STATUS, toastRefusal } from "./extensionText.js";

	/** The extensions store. */
	export let store;
	export let ext;

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	$: status = STATUS[ext.status];
	$: on = ext.enabled;
	let switching = false;

	async function toggle() {
		const { id } = ext;
		const next = !ext.enabled;
		switching = true;
		try {
			await store.setEnabled(id, next);
		} catch (err) {
			toastRefusal(toastStore, next ? "Not turned on" : "Not turned off", err);
		} finally {
			switching = false;
			// The switch moved with the click; it shows what Marasi has.
			on = ext.enabled;
		}
	}

	const uninstall = () => modalStore.trigger({ type: "component", component: "UninstallExtension", meta: { ext } });
</script>

<header class="flex h-12 flex-none items-center gap-2 border-b border-surface-500/30 px-4" data-testid="extension-header">
	<h1 class="min-w-0 flex-initial truncate text-sm font-bold" title="{ext.name} · {ext.packageId}">{ext.name}</h1>
	<span class="max-w-[30%] flex-none truncate font-mono text-2xs opacity-60">{ext.version}</span>
	<span class="min-w-0 flex-1 truncate font-mono text-2xs opacity-60">{$phoneWidth ? "" : ext.packageId}</span>
	<span class="flex flex-none items-center gap-1.5 text-xs font-semibold" data-testid="extension-status">
		<span class="h-2 w-2 rounded-full {status.dot}" title={status.label}></span>
		{#if !$phoneWidth}{status.label}{/if}
	</span>
	{#if ext.status !== "untrusted"}
		<span class="ext-toggle" title={ext.enabled ? "Turn off" : "Turn on"}>
			<SlideToggle name="Turn {ext.name} on" label="Turn {ext.name} on" size="sm" active="bg-success-500" bind:checked={on} disabled={switching} on:change={toggle} />
		</span>
	{/if}
	<button type="button" class="btn btn-sm flex-none px-2.5 {primaryVariant($modeCurrent)}" title="Uninstall" aria-label="Uninstall" on:click={uninstall}>
		<span class="flex h-5 items-center"><Trash2 size={14} aria-hidden="true" /></span>
	</button>
</header>

<style>
	/* Skeleton's toggle is an inline block, so its line box pushes it off centre. */
	.ext-toggle,
	.ext-toggle :global(.slide-toggle),
	.ext-toggle :global(.slide-toggle-label) {
		display: flex;
		flex: none;
		align-items: center;
	}
</style>
