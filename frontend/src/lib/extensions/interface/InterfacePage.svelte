<script>
	// One extension's interface: reads its HTML, runs it in its sandbox and
	// answers it. It stays mounted while other pages show (InterfacePages).
	// `entry` never changes: another version is another component.
	import { onDestroy } from "svelte";
	import { get } from "svelte/store";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { css, relay, sdk } from "virtual:interface-scripts";
	import { primaryVariant } from "../../launchpad/format.js";
	import { isSuperseded } from "../../service/errors.js";
	import { refusal } from "../extensionText.js";
	import { interfaceApp } from "./app.js";
	import { openBridge } from "./bridge.js";
	import { innerDocument, outerDocument, SANDBOX } from "./documents.js";
	import { hostFrame } from "./host.js";

	/** The interface, from extensionInterfaces. */
	export let entry;
	/** Whether it is the page on screen. */
	export let active;

	const app = interfaceApp();
	let shown = active;
	$: shown = active;
	// The outer frame's document, null while there is none.
	let frameText = null;
	let stopped = "";
	// Bumped by each opening, so a late read changes nothing.
	let opening = 0;

	async function open() {
		const mine = ++opening;
		frameText = null;
		stopped = "";
		try {
			const html = await app.extensions.asset(entry.id, entry.ui);
			const key = crypto.getRandomValues(new Uint32Array(4)).join("");
			if (mine !== opening) return;
			const inner = innerDocument({ html, sdk, css: entry.styles ? css : "", theme: get(app.theme), key });
			frameText = outerDocument({ inner, relay, key });
		} catch (err) {
			if (mine === opening && !isSuperseded(err)) stopped = refusal("Interface not opened", err).text;
		}
	}
	open();
	onDestroy(() => opening++);

	/** Starts the interface again, afresh. */
	export const reload = open;

	function host(frame) {
		const destroy = hostFrame(frame, {
			open: (port) => openBridge(port, { extension: entry, app, isShown: () => shown, isFocused: () => document.activeElement === frame && document.hasFocus(), onClose: stop }),
			onStop: stop,
		});
		return { destroy };
	}
	function stop() {
		frameText = null;
		stopped = "Interface stopped";
	}
</script>

<div class="h-full min-h-0" class:hidden={!active} data-testid="interface-page" data-interface={entry.id}>
	{#if stopped}
		<div class="flex h-full flex-col items-center justify-center gap-3 p-4 text-center" data-testid="interface-stopped">
			<p class="text-xs" role="status">{stopped}</p>
			<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={open}>Reload</button>
		</div>
	{:else if frameText}
		{#key frameText}
			<iframe use:host title={entry.label} sandbox={SANDBOX} referrerpolicy="no-referrer" srcdoc={frameText} class="block h-full w-full border-0" data-testid="interface-frame"></iframe>
		{/key}
	{/if}
</div>
