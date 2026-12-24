<script context="module">
	let cachedChromeProfiles = null;
</script>

<script>
	// Home: the project name with the capture controls, then the Overview
	// (lib/home/overview.js): Pending, then the figures with their breakdowns
	// by status and severity, each opening the page it counts. Until the
	// project's first pair, the capture checklist (lib/home/capture.js) takes
	// the figures' place. On a large
	// desktop window (DOCKED_QUERY) the Service log fills the rest of the page
	// under them, instead of opening in the drawer.
	import { GetChromeProfiles } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
	import { startChrome as startChromeOn } from "../lib/chrome.js";
	import { getDrawerStore, getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import { activeProject } from "../stores";
	import { homeStore } from "../stores/homeStore";
	import {
		chromeError,
		downloadCertificate,
		listenerModal,
		openNewProject,
		openProjectPicker,
		startListener,
		toggleListener,
	} from "../lib/globalActions.js";
	import { onDestroy, onMount } from "svelte";
	import { get } from "svelte/store";
	import { followChromeConfig } from "../lib/chromeConfigEvents.js";
	import { service } from "../lib/service/index.js";
	import { connectionStore } from "../stores/connectionStore.js";
	import { mobile, mobileCheck } from "../lib/platform.js";
	import CaptureControls from "../lib/home/CaptureControls.svelte";
	import CaptureChecklist from "../lib/home/CaptureChecklist.svelte";
	import { captureChecklist } from "../lib/home/capture.js";
	import { toastDone, toastError } from "../lib/toasts.js";
	import FigureGrid from "../lib/home/FigureGrid.svelte";
	import Breakdowns from "../lib/home/Breakdowns.svelte";
	import PendingItems from "../lib/home/PendingItems.svelte";
	import { openDestination, overview } from "../lib/home/homeOverview.js";
	import ServiceLog from "../lib/components/ServiceLog.svelte";
	import { DOCKED_QUERY, SERVICE_LOG_DRAWER, serviceLogDocked, toggleServiceLog } from "../lib/serviceLog.js";
	const drawerStore = getDrawerStore();
	const modalStore = getModalStore();
	const toastStore = getToastStore();
	let chromeProfiles = cachedChromeProfiles ?? [];

	const readChromeProfiles = () =>
		GetChromeProfiles()
			.then((profiles) => {
				cachedChromeProfiles = profiles;
				chromeProfiles = profiles;
			})
			.catch(chromeError(toastStore, "Error reading Chrome profiles"));

	onMount(() => {
		// Home activates live dashboard polling while visible, and reads the
		// counts and scope again unless startup populate() just loaded them.
		homeStore.setActive(true);
		homeStore.refreshDashboard({ ifStale: true });
		// The iOS app has no Chrome to start.
		mobileCheck.then((onMobile) => onMobile || readChromeProfiles());
		const stopChrome = followChromeConfig(service.on, {
			connectionKind: () => get(connectionStore).connection.kind,
			onPaths: () => {},
			onProfiles: readChromeProfiles,
		});
		return () => {
			homeStore.setActive(false);
			stopChrome();
		};
	});
	// The window decides whether the Service log docks; a phone never docks it.
	const dockedQuery = typeof window !== "undefined" ? window.matchMedia(DOCKED_QUERY) : null;
	let dockFits = dockedQuery?.matches ?? false;
	const followDockFits = (e) => (dockFits = e.matches);
	dockedQuery?.addEventListener("change", followDockFits);
	$: docked = dockFits && !$mobile;
	$: serviceLogDocked.set(docked);
	// Docking it shuts the drawer's copy, so the log never shows twice.
	$: if (docked && $drawerStore.open && $drawerStore.id === SERVICE_LOG_DRAWER.id) drawerStore.close();
	onDestroy(() => {
		dockedQuery?.removeEventListener("change", followDockFits);
		serviceLogDocked.set(false);
	});

	// The checklist stays a moment after the first pair arrives, its steps
	// ticked, before the figures take its place.
	const CAPTURED_MS = 2500;
	let holding = false;
	let waiting = false;
	let holdTimer = null;
	$: captureState = {
		dashboard: $homeStore.dashboard,
		listener: $homeStore.listener,
		listenerRead: $homeStore.listenerRead,
		connection: $connectionStore.connection,
	};
	$: if (captureChecklist(captureState)) waiting = true;
	else if (waiting) {
		waiting = false;
		// A project switch clears the counts: nothing was captured then.
		if ($homeStore.dashboard?.requests > 0) {
			holding = true;
			clearTimeout(holdTimer);
			holdTimer = setTimeout(() => (holding = false), CAPTURED_MS);
		}
	}
	$: checklist = captureChecklist(captureState, { holding });
	onDestroy(() => clearTimeout(holdTimer));
	// The checklist's first step is the listener, so Pending leaves it out.
	$: pending = checklist ? $overview.pending.filter((item) => item.id !== "listener") : $overview.pending;

	const copy = (text, done) =>
		navigator.clipboard
			.writeText(text)
			.then(() => toastDone(toastStore, done))
			.catch((err) => toastError(toastStore, "Failed to copy", err));

	const startChrome = (profile) =>
		startChromeOn(profile).catch(chromeError(toastStore, "Error starting Chrome"));
</script>

<div class="home no-select" class:mobile-home={$mobile} data-testid="home-overview">
	<div class="container mx-auto p-4 text-xs" class:pb-8={!docked} class:docked>
		<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-5">
			<div class="min-w-0">
				<p class="text-2xs opacity-60">Project</p>
				<h2 class="text-base font-bold truncate" data-testid="home-project">{$activeProject || "—"}</h2>
				{#if $overview.projectSize}
					<p class="text-2xs opacity-60" data-testid="home-project-size">{$overview.projectSize}</p>
				{/if}
			</div>
			<CaptureControls
				listener={$homeStore.listener}
				listenerBusy={$homeStore.listenerBusy}
				{chromeProfiles}
				mobile={$mobile}
				serviceLog={!docked}
				checklist={Boolean(checklist)}
				on:editListener={() => {
					if (!$modalStore[0]) modalStore.trigger(listenerModal(toastStore));
				}}
				on:toggleListener={() => toggleListener(toastStore)}
				on:openProject={() => {
					if (!$modalStore[0]) openProjectPicker(toastStore, modalStore);
				}}
				on:newProject={() => {
					if (!$modalStore[0]) openNewProject(toastStore, modalStore);
				}}
				on:downloadCertificate={() => downloadCertificate(toastStore)}
				on:startChrome={(e) => startChrome(e.detail)}
				on:openServiceLog={() => toggleServiceLog(drawerStore, $drawerStore)}
			/>
		</div>
		<div class="space-y-5" class:flex-none={docked}>
			{#if !checklist || pending.length}
				<PendingItems items={pending} on:open={(e) => openDestination(e.detail, { toastStore })} />
			{/if}
			{#if checklist}
				<CaptureChecklist
					{checklist}
					listenerBusy={$homeStore.listenerBusy}
					{chromeProfiles}
					mobile={$mobile}
					on:startListener={() => startListener(toastStore)}
					on:startChrome={(e) => startChrome(e.detail)}
					on:copyProxy={(e) => copy(e.detail, "Proxy address copied")}
					on:copyCertificateURL={(e) => copy(e.detail, "Certificate URL copied")}
					on:downloadCertificate={() => downloadCertificate(toastStore)}
				/>
			{:else}
				<div class="space-y-3">
					<FigureGrid figures={$overview.figures} on:open={(e) => openDestination(e.detail)} />
					<Breakdowns
						statusClasses={$overview.statusClasses}
						findings={$overview.findings}
						on:open={(e) => openDestination(e.detail)}
					/>
				</div>
			{/if}
		</div>
		{#if docked}
			<div class="docked-log mt-3">
				<ServiceLog embedded />
			</div>
		{/if}
	</div>
</div>

<style>
	.home {
		height: 100vh;
		overflow-y: auto;
	}
	/* The phone app: the page scrolls inside the frame, above the bottom bar,
	   full width so its edges line up with the connection banner's (px-4). */
	.home.mobile-home {
		height: 100%;
	}
	.mobile-home .container {
		max-width: none;
	}
	/* Docked, the page is a column as tall as the window, and the Service log
	   takes what the overview leaves, scrolling its own lines. A short window
	   keeps it at least 16rem, and the page scrolls instead. */
	.container.docked {
		display: flex;
		flex-direction: column;
		height: 100%;
	}
	.docked-log {
		flex: 1 0 16rem;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.docked-log > :global(*) {
		flex: 1;
		min-height: 0;
	}
</style>
