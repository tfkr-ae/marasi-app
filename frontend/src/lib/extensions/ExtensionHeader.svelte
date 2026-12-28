<script>
	// The selected extension's title bar: whether it is a watched version
	// (`extension push --watch`), its status, on/off switch, Open
	// for its interface, Add to
	// library while the library has no copy of the package, and Uninstall. An
	// extension that waits for approval has no switch: approving starts it.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { BookmarkPlus } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { extensionsApp } from "./app.js";
	import { goToRoute } from "../navigation.js";
	import { extensionInterfaces } from "../../stores/extensionInterfacesStore.js";
	import { STATUS } from "./extensionText.js";
	import { interfacePath } from "./interface/route.js";
	import SaveSwitch from "./SaveSwitch.svelte";
	import TitleBar from "./TitleBar.svelte";
	import { addInstalledToLibrary } from "./toLibrary.js";

	export let ext;

	const app = extensionsApp();
	$: status = STATUS[ext.status];
	let adding = false;

	async function addToLibrary() {
		adding = true;
		await addInstalledToLibrary(app, ext);
		adding = false;
	}
	const uninstall = () => app.modalStore.trigger({ type: "component", component: "UninstallExtension", meta: { ext } });
</script>

<TitleBar item={ext} removeLabel="Uninstall" onRemove={uninstall}>
	{#if ext.development}
		<span class="flex-none bg-primary-500 px-1 py-0.5 text-3xs font-bold uppercase leading-none text-white" title="From extension push --watch" data-testid="development-badge">{$phoneWidth ? "Dev" : "Development"}</span>
	{/if}
	<span class="flex flex-none items-center gap-1.5 text-xs font-semibold" data-testid="extension-status">
		<span class="h-2 w-2 rounded-full {status.dot}" title={status.label}></span>
		<span class:sr-only={$phoneWidth}>{status.label}</span>
	</span>
	{#if ext.status !== "untrusted"}
		<span class="flex-none" title={ext.enabled ? "Turn off" : "Turn on"}>
			<SaveSwitch
				label="Turn {ext.name} on"
				value={ext.enabled}
				onChange={(on) => app.store.setEnabled(ext.id, on)}
				refused={(on) => (on ? "Not turned on" : "Not turned off")}
			/>
		</span>
	{/if}
	{#if $extensionInterfaces.some((e) => e.id === ext.id)}
		<button type="button" class="btn btn-sm flex-none {primaryVariant($modeCurrent)}" data-testid="open-interface" on:click={() => goToRoute(interfacePath(ext.id))}>Open</button>
	{/if}
	{#if !ext.libraryVersion}
		<button
			type="button"
			class="btn btn-sm flex-none {$phoneWidth ? 'px-2.5' : ''} {primaryVariant($modeCurrent)}"
			title="Add to library"
			aria-label="Add to library"
			disabled={adding}
			on:click={addToLibrary}
		>
			{#if $phoneWidth}
				<span class="flex h-5 items-center"><BookmarkPlus size={14} aria-hidden="true" /></span>
			{:else}
				<span class="btn-content"><BookmarkPlus size={13} class="mr-1" aria-hidden="true" />Add to library</span>
			{/if}
		</button>
	{/if}
</TitleBar>
