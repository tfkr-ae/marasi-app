<script>
	// One extension's interface: reads its HTML, asks first when this device
	// hasn't approved it, runs it in its sandbox and answers it. It stays
	// mounted while other pages show (InterfacePages).
	// `entry` never changes: another version is another component.
	import { onDestroy, tick } from "svelte";
	import { get } from "svelte/store";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { css, relay, sdk } from "virtual:interface-scripts";
	import { primaryVariant } from "../../launchpad/format.js";
	import { isSuperseded } from "../../service/errors.js";
	import { refusal } from "../extensionText.js";
	import { interfaceApp } from "./app.js";
	import ApproveInterface from "./ApproveInterface.svelte";
	import { openBridge } from "./bridge.js";
	import { innerDocument, outerDocument, SANDBOX } from "./documents.js";
	import { hostFrame } from "./host.js";

	/** The interface, from extensionInterfaces. */
	export let entry;
	/** Whether it is the page on screen. */
	export let active;

	const app = interfaceApp();
	const { approvals } = app;
	let shown = active;
	$: shown = active;
	let page;
	// WebKit leaves the keyboard with a hidden frame, and the app would get no key. There, a frame's blur() does nothing.
	$: if (!active && page?.contains(document.activeElement)) window.focus();
	// The outer frame's document, null while there is none.
	let frameText = null;
	let stopped = "";
	// While it waits for approval: `{html, before, declined}`, with the HTML it
	// received, which hasn't run, and the permissions approved here before.
	let asking = null;
	// The HTML that runs without an approval, as a watched version, else null.
	let watched = null;
	// Bumped by each opening, so a late read changes nothing.
	let opening = 0;
	// Lets go of the web view's network, closed while this may run
	// (service/webViewNetwork.js). Null while it isn't held.
	let release = null;

	async function open() {
		const mine = ++opening;
		frameText = null;
		stopped = "";
		asking = null;
		watched = null;
		try {
			const html = await app.extensions.asset(entry.id, entry.ui);
			const reviewed = await approvals.review(entry, html);
			if (mine !== opening) return;
			if (reviewed.approved || reviewed.watched) await run(html, reviewed);
			else ask(html, reviewed);
		} catch (err) {
			if (mine !== opening) return;
			if (!isSuperseded(err)) stopped = refusal("Interface not opened", err).text;
			letGo();
		}
	}
	// Once nothing of it is left on the page. A reload keeps the network held.
	async function letGo() {
		const done = release;
		release = null;
		if (!done) return;
		await tick();
		done();
	}
	function ask(html, { permissions }) {
		opening++;
		letGo();
		frameText = null;
		watched = null;
		asking = { html, before: permissions, declined: false };
	}
	// Runs `html`, which this device approved, or which may run as a watched version.
	async function run(html, { approved }) {
		const mine = ++opening;
		asking = null;
		watched = approved ? null : html;
		if (!release) {
			try {
				const held = await app.holdNetwork(stopForTool);
				if (mine !== opening) return held();
				release = held;
			} catch (err) {
				if (mine !== opening) return;
				watched = null;
				stopped = err?.code === "network_in_use" ? err.message : refusal("Interface not opened", err).text;
				return;
			}
		}
		const key = crypto.getRandomValues(new Uint32Array(4)).join("");
		const inner = innerDocument({ html, sdk, css: entry.styles ? css : "", theme: get(app.theme), key });
		frameText = outerDocument({ inner, relay, key });
	}
	// It may have been approved since: here, or with its extension. Or a normal
	// install of the same version ended what let a watched one run.
	async function recheck() {
		const mine = opening;
		const html = asking?.html ?? watched;
		const reviewed = await approvals.review(entry, html);
		if (mine !== opening) return;
		if (asking) {
			// After Not now, only an approval starts it.
			if (reviewed.approved || (reviewed.watched && !asking.declined)) await run(html, reviewed);
		} else if (watched !== null) {
			if (reviewed.approved) watched = null;
			else if (!reviewed.watched) ask(html, reviewed);
		}
	}
	open();
	onDestroy(approvals.subscribe(() => (asking || watched !== null) && recheck().catch((err) => console.error("Checking an interface's approval failed:", err))));
	onDestroy(() => {
		opening++;
		letGo();
	});

	/** Starts the interface again, afresh. */
	export const reload = open;

	function host(frame) {
		const destroy = hostFrame(frame, {
			open: (port, { wasUsed, presses }) => openBridge(port, { extension: entry, app, isShown: () => shown, isFocused: () => document.activeElement === frame && document.hasFocus(), wasUsed, presses, onClose: stop }),
			onStop: stop,
		});
		return { destroy };
	}
	function stop() {
		opening++;
		frameText = null;
		asking = null;
		watched = null;
		stopped = "Interface stopped";
		letGo();
	}
	// Interactsh or CyberChef needs the network, which opens once this resolves.
	async function stopForTool() {
		release = null;
		stop();
		await tick();
		await app.stores.saveBeforeLeaving();
	}
</script>

<div bind:this={page} class="h-full min-h-0" class:hidden={!active} data-testid="interface-page" data-interface={entry.id}>
	{#if stopped}
		<div class="flex h-full flex-col items-center justify-center gap-3 p-4 text-center" data-testid="interface-stopped">
			<p class="text-xs" role="status">{stopped}</p>
			<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={open}>Reload</button>
		</div>
	{:else if asking?.declined}
		<div class="flex h-full flex-col items-center justify-center gap-3 p-4 text-center" data-testid="interface-declined">
			<p class="text-xs" role="status">Needs approval</p>
			<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={() => (asking = { ...asking, declined: false })}>Review</button>
		</div>
	{:else if asking}
		<ApproveInterface {entry} before={asking.before} onApprove={() => approvals.approve(entry, asking.html)} onDecline={() => (asking = { ...asking, declined: true })} />
	{:else if frameText}
		{#key frameText}
			<iframe use:host title={entry.label} sandbox={SANDBOX} referrerpolicy="no-referrer" srcdoc={frameText} class="block h-full w-full border-0" data-testid="interface-frame"></iframe>
		{/key}
	{/if}
</div>
