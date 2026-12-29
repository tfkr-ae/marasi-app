<script>
	// One extension's interface: reads its HTML, asks first when this device
	// hasn't approved it, runs it in its sandbox and answers it. It stays
	// mounted while other pages show (InterfacePages).
	// `entry` never changes: another version is another component.
	import { onDestroy, onMount, tick } from "svelte";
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
	/** Whether it ever was. One with `background` that wasn't runs only if that was agreed to. */
	export let visited;

	const app = interfaceApp();
	const { approvals, starts } = app;
	let shown = active;
	$: shown = active;
	let page;
	// Whether the interface in the frame has its port: until then it is opening.
	let running = false;
	// Whether a button that was just pressed is gone, whose focus goes to what replaced it.
	let pressed = false;
	const takeFocus = (element) => {
		if (pressed) element.focus({ preventScroll: true });
		pressed = false;
	};
	// WebKit leaves the keyboard with a hidden frame, and the app would get no key. There, a frame's blur() does nothing.
	$: if (!active && page?.contains(document.activeElement)) window.focus();
	// The outer frame's document, null while there is none.
	let frameText = null;
	let stopped = "";
	// While it waits for approval: `{html, before, declined}`, with the HTML it
	// received, which hasn't run, and the permissions approved here before.
	let asking = null;
	// Whether it may run, and waits for a visit, or for its switch.
	let waiting = false;
	$: if (waiting && (visited || $starts.on.includes(entry.packageId))) open();
	// The HTML that runs without an approval, as a watched version, else null.
	let watched = null;
	// Bumped by each opening, so a late read changes nothing.
	let opening = 0;
	// Lets go of the web view's network, closed while this may run
	// (service/webViewNetwork.js). Null while it isn't held.
	let release = null;

	// Calls off the guard of the one that runs, null for none.
	let unguard = null;
	function gone() {
		unguard?.();
		unguard = null;
	}

	async function open() {
		const mine = ++opening;
		gone();
		running = false;
		frameText = null;
		stopped = "";
		asking = null;
		waiting = false;
		watched = null;
		try {
			const html = await app.extensions.asset(entry.id, entry.ui);
			const reviewed = await approvals.review(entry, html);
			if (mine !== opening) return;
			if (reviewed.approved || reviewed.watched) await start(html, reviewed);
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
	// Bumped by each decision to run it or to ask, so that one that still waits
	// for the network or its guard doesn't run what has to ask by then.
	let decided = 0;
	function ask(html, { permissions }) {
		decided++;
		gone();
		letGo();
		frameText = null;
		watched = null;
		asking = { html, before: permissions, declined: false };
	}
	// Not by itself, unless its approval said so or its switch was turned on.
	async function start(html, reviewed) {
		if (!entry.background || visited || reviewed.agreed || $starts.on.includes(entry.packageId)) return run(html, reviewed);
		asking = null;
		waiting = true;
	}
	// Runs `html`, which this device approved, or which may run as a watched
	// version, once the network is closed. One that can start by itself runs
	// only under guard, also when it was visited: if it hangs, it must not
	// start at the next launch.
	async function run(html, { approved }) {
		const mine = opening;
		const decision = ++decided;
		const late = () => mine !== opening || decision !== decided;
		asking = null;
		watched = approved ? null : html;
		if (!release) {
			try {
				const held = await app.holdNetwork(stopForTool);
				if (late()) return held();
				release = held;
			} catch (err) {
				if (late()) return;
				watched = null;
				stopped = err?.code === "network_in_use" ? err.message : `Interface not opened: ${err.message}`;
				return;
			}
		}
		if (entry.background) {
			const end = await starts.begin(entry.packageId);
			if (late()) return end();
			unguard = end;
		}
		const key = crypto.getRandomValues(new Uint32Array(4)).join("");
		const inner = innerDocument({ html, sdk, css: entry.styles ? css : "", theme: get(app.theme), key });
		frameText = outerDocument({ inner, relay, key });
	}
	function show(how) {
		pressed = true;
		asking = { ...asking, ...how };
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
			if (!reviewed.approved && (!reviewed.watched || asking.declined)) return;
			try {
				await start(html, reviewed);
			} catch (err) {
				if (mine !== opening) return;
				stopped = refusal("Interface not opened", err).text;
				letGo();
			}
		} else if (watched !== null) {
			if (reviewed.approved) watched = null;
			else if (!reviewed.watched) ask(html, reviewed);
		}
	}
	open();
	onDestroy(approvals.subscribe(() => waiting && open()));
	onDestroy(approvals.subscribe(() => (asking || watched !== null) && recheck().catch((err) => console.error("Checking an interface's approval failed:", err))));
	onDestroy(() => {
		opening++;
		gone();
		letGo();
	});

	/** Starts the interface again, afresh. */
	export const reload = open;

	function host(frame) {
		const destroy = hostFrame(frame, {
			open(port, { wasUsed, presses }) {
				refresh(frame);
				running = true;
				return openBridge(port, { extension: entry, app, isShown: () => shown, isFocused: () => document.activeElement === frame && document.hasFocus(), wasUsed, presses, onClose: stop });
			},
			onStop: stop,
		});
		return { destroy };
	}
	// The phones' web views lose track of a frame in a frame until its size
	// changes. iOS leaves it unpainted as it opens, and on Android it doesn't
	// scroll after a menu or modal over it closed.
	function refresh(frame) {
		if (!frame || get(platform) === "desktop") return;
		frame.style.height = "calc(100% - 1px)";
		setTimeout(() => (frame.style.height = ""), 100);
	}
	onMount(() => {
		// A modal makes the app inert (overlayIsolation.js), and so does the menu,
		// by being an open dialog.
		let covered = false;
		const watch = new MutationObserver(() => {
			const was = covered;
			covered = Boolean(page.closest("[inert]") || document.querySelector("dialog[open]"));
			if (was && !covered) refresh(page.querySelector("iframe"));
		});
		watch.observe(document.documentElement, { subtree: true, attributeFilter: ["inert", "open"] });
		return () => watch.disconnect();
	});
	function stop() {
		opening++;
		gone();
		frameText = null;
		asking = null;
		waiting = false;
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

<div bind:this={page} class="interface-page relative h-full min-h-0" class:hidden={!active} data-testid="interface-page" data-interface={entry.id}>
	{#if stopped}
		<div class="flex h-full flex-col items-center justify-center gap-3 p-4 text-center" data-testid="interface-stopped">
			<p class="text-xs" role="status">{stopped}</p>
			<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={open}>Reload</button>
		</div>
	{:else if asking?.declined}
		<div class="flex h-full flex-col items-center justify-center gap-3 p-4 text-center" data-testid="interface-declined">
			<p class="text-xs" role="status">Needs approval</p>
			<button use:takeFocus type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={() => show({ declined: false })}>Review</button>
		</div>
	{:else if asking}
		<ApproveInterface {entry} before={asking.before} onApprove={() => approvals.approve(entry, asking.html)} onDecline={() => show({ declined: true })} {takeFocus} />
	{:else}
		{#if !running && !waiting}<p class="opening absolute inset-0 flex items-center justify-center p-4 text-xs text-dim-60" role="status" data-testid="interface-opening">Opening…</p>{/if}
		{#if frameText}
			{#key frameText}
				<iframe use:host title={entry.title} sandbox={SANDBOX} referrerpolicy="no-referrer" srcdoc={frameText} class="block h-full w-full border-0" data-testid="interface-frame"></iframe>
			{/key}
		{/if}
	{/if}
</div>

<style>
	/* One that opens at once shows none of it. */
	.opening {
		animation: appear 1ms 600ms both;
	}
	@keyframes appear {
		from {
			visibility: hidden;
		}
	}
	/* On a phone the interface ends above the keyboard and, where no bottom
	   bar does it (on its side, unfolded), the home indicator, and starts
	   where iOS slid the page to (lib/keyboard.js). It can't do so itself: a
	   frame knows neither. The page keeps its own colour around it. */
	:global(html.mobile) .interface-page {
		padding-top: var(--keyboard-scroll, 0px);
		padding-bottom: max(var(--keyboard-height, 0px), var(--safe-bottom) - var(--keyboard-scroll, 0px));
	}
	@media (max-width: 40rem) {
		:global(html.mobile) .interface-page {
			padding-bottom: max(0px, var(--keyboard-height, 0px) - var(--bottom-bar-height, 0px));
		}
	}
</style>
