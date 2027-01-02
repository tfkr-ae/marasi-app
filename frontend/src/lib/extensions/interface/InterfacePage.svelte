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
	import { focusableSelector } from "../../overlayIsolation.js";
	import { isSuperseded } from "../../service/errors.js";
	import { showToast } from "../../toasts.js";
	import { refusal, shortName } from "../extensionText.js";
	import { interfaceApp } from "./app.js";
	import ApproveInterface from "./ApproveInterface.svelte";
	import { openBridge } from "./bridge.js";
	import { innerDocument, viewDocument } from "./documents.js";
	import { hostInterface } from "./host.js";
	import { infoOf } from "./parts/info.js";
	import { pageColour } from "./placement.js";
	import { createTerminationRecovery } from "./recovery.js";
	import { followSlotRect } from "./rehost.js";

	/** The interface, from extensionInterfaces. */
	export let entry;
	/** Whether it is the page on screen. */
	export let active;
	/** Whether it ever was. One with `background` that wasn't runs only if that was agreed to. */
	export let visited;
	/** Optional preview container element to re-host this running interface into (ADR 2026-12-29). */
	export let slot = null;

	const app = interfaceApp();
	const { approvals, starts } = app;
	const recovery = createTerminationRecovery();
	let docHidden = typeof document !== "undefined" && document.hidden;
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
	// What runs: `{views, inner}`, null while nothing does (host.js).
	let content = null;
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
	async function open() {
		const mine = ++opening;
		running = false;
		content = null;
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
		}
	}
	// Bumped by each decision to run it or to ask, so that one that still waits
	// for the views doesn't run what has to ask by then.
	let decided = 0;
	function ask(html, { permissions }) {
		decided++;
		content = null;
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
	// version.
	async function run(html, { approved }) {
		const mine = opening;
		const decision = ++decided;
		asking = null;
		watched = approved ? null : html;
		const views = await app.views();
		const editor = entry.editor ? (await import("virtual:interface-editor")).editor : "";
		if (mine !== opening || decision !== decided) return;
		const id = crypto.getRandomValues(new Uint32Array(4)).join("");
		const initialInfo = infoOf({
			id: entry.id,
			app,
			extension: () => get(app.extensions).installed.find((e) => e.id === entry.id) ?? null,
		});
		const inner = innerDocument({ html, sdk, editor, css: entry.styles ? css : "", theme: get(app.theme), info: initialInfo, key: id });
		content = { views, inner: { html: inner, id } };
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
			}
		} else if (watched !== null) {
			if (reviewed.approved) watched = null;
			else if (!reviewed.watched) ask(html, reviewed);
		}
	}
	open();
	onDestroy(approvals.subscribe(() => waiting && open()));
	onDestroy(approvals.subscribe(() => (asking || watched !== null) && recheck().catch((err) => console.error("Checking an interface's approval failed:", err))));
	onDestroy(() => opening++);

	function syncVisibility() {
		docHidden = typeof document !== "undefined" && document.hidden;
		if (!docHidden && shown && recovery.onVisible()) open();
	}
	if (typeof document !== "undefined") {
		document.addEventListener("visibilitychange", syncVisibility);
		window.addEventListener("pageshow", syncVisibility);
		onDestroy(() => {
			document.removeEventListener("visibilitychange", syncVisibility);
			window.removeEventListener("pageshow", syncVisibility);
		});
	}
	$: if (shown && !docHidden && recovery.onVisible()) open();

	/** Starts the interface again, afresh. */
	export function reload() {
		recovery.reset();
		return open();
	}

	// Whether it has stopped answering. It can't take the app with it.
	let stuck = false;
	let hosted = null;
	let frameEl = null;
	let slotRect = null;
	let stopSlot = null;

	function trackSlot(next) {
		stopSlot?.();
		stopSlot = null;
		if (!next) {
			slotRect = null;
			return;
		}
		stopSlot = followSlotRect(next, (rect) => (slotRect = rect));
	}
	$: trackSlot(slot);
	onDestroy(() => stopSlot?.());

	function host(element, { views, inner }) {
		frameEl = element;
		hosted = hostInterface(element, {
			views,
			inner,
			documentWith: (key) => viewDocument({ relay, key, background: pageColour() }),
			open(port, given) {
				running = true;
				return openBridge(port, { extension: entry, app, isShown: () => shown, ...given, onClose: () => stop() });
			},
			onStop: stop,
			onTerminated: handleTerminated,
			onStuck: (now) => (stuck = now),
			onTab: (back) => leaveBy(slot || element, back),
		});
		const stopColour = app.theme.subscribe(() => requestAnimationFrame(() => hosted?.background(pageColour())));
		if (slot) hosted.rehost(slot);
		hosted.show(shown);
		return {
			destroy() {
				stopColour();
				hosted.close();
				hosted = null;
				frameEl = null;
				stuck = false;
			},
		};
	}
	$: hosted?.rehost(slot || frameEl);
	$: hosted?.show(shown);
	// Out of sight nobody can reload it, and it may be using a whole processor
	// core. One that starts by itself would do so again at each start.
	$: if (stuck && !shown) endStuck();
	function endStuck() {
		stop("Interface stopped: not responding");
		const starting = entry.background && !$starts.off.includes(entry.packageId);
		showToast(app.page.toastStore, "warning", `${shortName(entry.name)} stopped responding${starting ? ". It no longer starts with the project" : ""}`);
		if (starting) app.starts.turn(entry.packageId, false).catch((err) => console.error("Turning an interface's start off failed:", err));
	}
	// Tab out of it goes to what is next to it on the app's page.
	function leaveBy(element, back) {
		const all = [...document.querySelectorAll(focusableSelector)].filter((e) => e.tabIndex >= 0 && e.getClientRects().length && !e.closest("[inert]"));
		const next = all.at((all.indexOf(element) + (back ? -1 : 1)) % all.length);
		if (next && next !== element) next.focus();
	}
	function handleTerminated() {
		const action = recovery.onTerminated({ visible: shown && !docHidden });
		if (action === "reload") {
			open();
		} else if (action === "defer") {
			opening++;
			running = false;
			content = null;
			asking = null;
			waiting = false;
			watched = null;
			stuck = false;
		} else {
			stop("Interface stopped");
		}
	}
	function stop(why) {
		opening++;
		content = null;
		asking = null;
		waiting = false;
		watched = null;
		stopped = why ?? "Interface stopped";
	}
</script>

<div
	bind:this={page}
	class="interface-page relative h-full min-h-0"
	class:interface-page-slotted={Boolean(slot)}
	class:bg-surface-50={Boolean(slot) && (!running || stuck || Boolean(stopped) || Boolean(asking))}
	class:dark:bg-surface-900={Boolean(slot) && (!running || stuck || Boolean(stopped) || Boolean(asking))}
	class:hidden={!active || (Boolean(slot) && (!slotRect || slotRect.width <= 0 || slotRect.height <= 0))}
	style:position={slot ? "fixed" : null}
	style:left={slot && slotRect ? `${slotRect.x}px` : null}
	style:top={slot && slotRect ? `${slotRect.y}px` : null}
	style:width={slot && slotRect ? `${slotRect.width}px` : null}
	style:height={slot && slotRect ? `${slotRect.height}px` : null}
	style:z-index={slot ? 10 : null}
	data-testid="interface-page"
	data-interface={entry.id}
>
	{#if stopped}
		<div class="flex h-full flex-col items-center justify-center gap-3 p-4 text-center" data-testid="interface-stopped">
			<p class="text-xs" role="status">{stopped}</p>
			<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={reload}>Reload</button>
		</div>
	{:else if asking?.declined}
		<div class="flex h-full flex-col items-center justify-center gap-3 p-4 text-center" data-testid="interface-declined">
			<p class="text-xs" role="status">Needs approval</p>
			<button use:takeFocus type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={() => show({ declined: false })}>Review</button>
		</div>
	{:else if asking}
		<ApproveInterface {entry} before={asking.before} onApprove={() => approvals.approve(entry, asking.html)} onDecline={() => show({ declined: true })} {takeFocus} />
	{:else}
		{#if !running && !waiting && !stuck}<p class="opening absolute inset-0 flex items-center justify-center p-4 text-xs text-dim-60" role="status" data-testid="interface-opening">Opening…</p>{/if}
		{#if stuck}
			<div class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center" data-testid="interface-stuck">
				<p class="text-xs" role="status">Interface not responding</p>
				<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={reload}>Reload</button>
			</div>
		{/if}
		{#if content}
			{#key content}
				<!-- svelte-ignore a11y-no-noninteractive-tabindex -->
				<div use:host={content} role="region" aria-label={entry.title} title={entry.title} tabindex="0" class="h-full w-full outline-none" class:invisible={stuck} data-testid="interface-frame"></div>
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
	:global(html.mobile) .interface-page:not(.interface-page-slotted) {
		padding-top: var(--keyboard-scroll, 0px);
		padding-bottom: max(var(--keyboard-height, 0px), var(--safe-bottom) - var(--keyboard-scroll, 0px));
	}
	@media (max-width: 40rem) {
		:global(html.mobile) .interface-page:not(.interface-page-slotted) {
			padding-bottom: max(0px, var(--keyboard-height, 0px) - var(--bottom-bar-height, 0px));
		}
	}
</style>
