<script>
	// One extension's interface: reads its HTML, asks first when this device
	// hasn't approved it, runs it in its sandbox and answers it. It stays
	// mounted while other pages show (InterfacePages).
	// `entry` never changes: another version is another component.
	import { onDestroy } from "svelte";
	import { get } from "svelte/store";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { css, relay, sdk } from "virtual:interface-scripts";
	import { primaryVariant } from "../../launchpad/format.js";
	import { platform } from "../../platform.js";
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
	// Bumped by each opening, so a late read changes nothing.
	let opening = 0;

	async function open() {
		const mine = ++opening;
		frameText = null;
		stopped = "";
		asking = null;
		try {
			const html = await app.extensions.asset(entry.id, entry.ui);
			const { approved, permissions } = await approvals.review(entry, html);
			if (mine !== opening) return;
			if (approved) run(html);
			else asking = { html, before: permissions, declined: false };
		} catch (err) {
			if (mine === opening && !isSuperseded(err)) stopped = refusal("Interface not opened", err).text;
		}
	}
	// Runs `html`, which this device approved.
	function run(html) {
		const key = crypto.getRandomValues(new Uint32Array(4)).join("");
		const inner = innerDocument({ html, sdk, css: entry.styles ? css : "", theme: get(app.theme), key });
		frameText = outerDocument({ inner, relay, key });
	}
	// It may have been approved since: here, or with its extension.
	async function recheck() {
		const mine = opening;
		const { html } = asking;
		const { approved } = await approvals.review(entry, html);
		if (!approved || mine !== opening || !asking) return;
		asking = null;
		run(html);
	}
	open();
	onDestroy(approvals.subscribe(() => asking && recheck().catch((err) => console.error("Checking an interface's approval failed:", err))));
	onDestroy(() => opening++);

	/** Starts the interface again, afresh. */
	export const reload = open;

	function host(frame) {
		const destroy = hostFrame(frame, {
			open: (port, wasUsed) => (repaint(frame), openBridge(port, { extension: entry, app, isShown: () => shown, isFocused: () => document.activeElement === frame && document.hasFocus(), wasUsed, onClose: stop })),
			onStop: stop,
		});
		return { destroy };
	}
	// iOS leaves a frame in a frame unpainted, but for a few layers, until its
	// size changes.
	function repaint(frame) {
		if (get(platform) !== "ios") return;
		frame.style.height = "calc(100% - 1px)";
		setTimeout(() => (frame.style.height = ""), 100);
	}
	function stop() {
		frameText = null;
		stopped = "Interface stopped";
	}
</script>

<div bind:this={page} class="interface-page h-full min-h-0" class:hidden={!active} data-testid="interface-page" data-interface={entry.id}>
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

<style>
	/* On a phone the interface ends above the keyboard and, where no bottom
	   bar does it (on its side, unfolded), the home indicator, and starts
	   where iOS slid the page to (lib/keyboard.js). It can't do so itself: a
	   frame knows neither. The page keeps its own colour around it. */
	:global(html.mobile) .interface-page {
		padding-top: var(--keyboard-scroll, 0px);
		padding-bottom: max(var(--keyboard-height, 0px), var(--safe-bottom));
	}
	@media (max-width: 40rem) {
		:global(html.mobile) .interface-page {
			padding-bottom: max(0px, var(--keyboard-height, 0px) - var(--bottom-bar-height, 0px));
		}
	}
</style>
