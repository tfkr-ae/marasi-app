<script>
	import Logo from "../lib/components/Logo.svelte";
	import OpeningScreen from "../lib/components/OpeningScreen.svelte";
	import ConnectionBanner from "../lib/components/ConnectionBanner.svelte";
	import LazyModal from "../lib/components/LazyModal.svelte";
	import { QUIT_QUESTION_EVENT, quitAnswerOf } from "../lib/connection/quitQuestion.js";
	import ConnectionRailTile from "../lib/connection/ConnectionRailTile.svelte";
	import OutdatedInstance from "../lib/connection/OutdatedInstance.svelte";
	import CLIMismatch from "../lib/connection/CLIMismatch.svelte";
	import { projectName } from "../lib/openProgress.js";
	import {
		filePickerShown,
		openingUpdateAction,
		pagesHeld,
		SLOW_LOAD_MS,
		startupOffersConnections,
		startupOffersContinue,
		startupOffersProjectSwitch,
		startupOffersRetry,
		startupText,
		startupUpdateAction,
	} from "../lib/connection/status.js";
	import { neutralVariant, primaryVariant } from "../lib/launchpad/format.js";
	import {
		computePosition,
		autoUpdate,
		offset,
		shift,
		flip,
		arrow,
	} from "@floating-ui/dom";
	import {
		initializeStores,
		Toast,
		Modal,
		AppRail,
		AppRailAnchor,
		getDrawerStore,
		getToastStore,
		getModalStore,
		modeCurrent,
		storePopup,
	} from "@skeletonlabs/skeleton";
	initializeStores();
	import { onDestroy, onMount, tick } from "svelte";

	import { SettingsIcon } from "svelte-feather-icons";
	import { goToRoute, preloadRoute, scheduleRoutePreloads } from "../lib/navigation.js";
	import "../app.css";
	import { page } from "$app/stores";
	import {
		readConfig,
		appState,
	} from "../stores.js";
	import {
		projectStore,
		opening,
		openingShown,
		pagesKey,
		loadedProject,
		startupPart,
	} from "../stores/projectStore.js";
	import { openProjectFile, openProjectPicker, retryOpen, stayInProject } from "../lib/globalActions.js";
	import { connectionStore } from "../stores/connectionStore";
	import { localCLIStore } from "../stores/localCLIStore.js";
	import {
		cliMissing,
		connectionErrorText,
		outdatedVersion,
		shouldOfferCLISetup,
	} from "../lib/connection/cli.js";
	import { failedStartMismatch } from "../lib/connection/carried.js";
	import { connectionsModal } from "../lib/connection/modal.js";
	import { findingStore } from "../stores/findingStore.js";
	import { testCaseStore } from "../stores/testCaseStore.js";
	import { reportUnsavedDrafts } from "../stores/launchpadStore";
	import {
		TOOL_DOCUMENTS_FLUSH_EVENT,
		onRemoteToolDocumentDeleted,
		onRemoteToolDocumentRenamed,
		reportOpenToolDocuments,
		toolDocuments,
	} from "../lib/tools/documents.js";
	import { reportLogbookEdits } from "../stores/logbookStore";
	import { reportUnsavedWorkshopEdits } from "../stores/workshopRigsStore.js";
	import { reportUnsavedWaypointEdits } from "../stores/waypointStore.js";
	import {
		checkpointItemContext,
		checkpointStore,
	} from "../stores/checkpointStore";
	import { checkpointBadge } from "../lib/checkpointBadge.js";
	import { armoryBadge } from "../lib/armory/armoryBadge.js";
	import { followerFor } from "../lib/extensions/actions.js";
	import { reviewExtension } from "../lib/extensions/approval.js";
	import { waitingBadge, waitingText } from "../lib/extensions/waiting.js";
	import { workshopIndicator } from "../lib/workshop/workshopIndicator.js";
	import { workshopStore } from "../stores/workshopStore.js";
	import { interfaceTileBadge } from "../lib/extensions/interface/badge.js";
	import { interfaceIcon } from "../lib/extensions/interface/icons.js";
	import InterfacePages from "../lib/extensions/interface/InterfacePages.svelte";
	import { interfaceIdOf, interfacePath, reopenablePath } from "../lib/extensions/interface/route.js";
	import { extensionInterfaces } from "../stores/extensionInterfacesStore.js";
	import { extensionNotifications } from "../stores/extensionNotificationsStore.js";
	import { extensionsStore } from "../stores/extensionsStore.js";
	import { interfaceBadges } from "../stores/interfaceBadgesStore.js";
	import { activeCountsOf, armoryStore } from "../stores/armoryStore";
	import { select } from "../lib/storeSelect.js";
	import { keyOf } from "../lib/checkpoint/itemContext.js";
	import { abandonLabel, abandonText } from "../lib/checkpoint/items.js";
	import { drawerKeybindingState, ledgerStore } from "../stores/ledgerStore";
	import { applyTextSize, systemTextScale, textSize } from "../stores/textSizeStore.js";
	import { watchSystemTextScale } from "../lib/systemTextScale.js";
	import { off, on, setWindowTitle } from "../lib/runtime.js";
	import { pageName, windowTitle } from "../lib/windowTitle.js";
	import { chefShown, mobile, mobileCheck, platform, platformCheck } from "../lib/platform.js";
	import { applyColourScheme, setLightMode } from "../lib/lightMode.js";
	import { androidNative } from "../lib/androidNative.js";
	import { androidBack } from "../lib/androidBack.js";
	import { installSwipeToClose } from "../lib/swipeToClose.js";
	import { followKeyboard } from "../lib/keyboard.js";
	import { installLongPress, keepKeyboardDown } from "../lib/touch.js";
	import { installMenuSwipe } from "../lib/menuSwipe.js";
	import AppDrawer from "../lib/components/AppDrawer.svelte";
	import {
		AnswerQuitQuestion,
		OpenFileDialog,
		ReportWindowState,
		ToolDocumentsFlushed,
	} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
	import { startSpec } from "../lib/startSpec.js";
	import { Moon, Sun } from "lucide-svelte";
	import { RAIL_ICONS } from "../lib/railIcons.js";
	import { projectBottomBar, visibleRailPages } from "../lib/railOrder.js";
	import { createRailDragController } from "../lib/railDrag.js";
	import { showToast, toastDone, toastError, toastJump, toastWarning } from "../lib/toasts.js";
	import { railOrder, railPages, saveRailOrder } from "../stores/railOrderStore.js";
	import BottomBar from "../lib/components/BottomBar.svelte";
	import { closeTopOverlay, isolateOverlays } from "../lib/overlayIsolation.js";
	import { askInterfaceBack } from "../lib/extensions/interface/back.js";
	import { kindOf, MESSAGES_MODAL } from "../lib/messages/kinds.js";
	import GlobalMenu from "../lib/components/MarasiMenu/GlobalMenu.svelte";
	import SelectionChefButton from "../lib/tools/cyberchef/SelectionChefButton.svelte";
	import EditorSelectionMenu from "../lib/tools/EditorSelectionMenu.svelte";
	import {
		updateState,
		checkForUpdatesAndShowResult,
		refreshUpdateState,
		onUpdateAvailable,
		onUpdateProgress,
		onUpdateInstalled,
		onUpdateFailed,
	} from "../stores/updateStore";
	import {
		settingsIconIndicator,
		settingsPath,
		updateIndicatorLabel,
		updatePanelModal,
	} from "../lib/updates.js";
	import { get } from "svelte/store";
	import {
		installMenuShortcuts,
		menuDispatcher,
		websocketTab,
		streamTab,
		armoryDrawer,
		checkpointView,
		workshopMode,
		keybindingCapture,
	} from "../lib/keybindings/app.js";
	import { interactActivator } from "../lib/interact.js";
	let showInteract = false;

	// Lazy-loaded persistent tool components (stay mounted inside {#key $pagesKey}
	// once first visited so warm transitions back to them are instantaneous).
	let Interact;
	let CyberChefView;
	let ExcalidrawView;
	let cyberchefVisitedKey = null;
	let excalidrawVisitedKey = null;

	const loadInteract = async () => {
		if (!Interact) {
			const module = await import(
				"../lib/components/Interact.svelte"
			);
			Interact = module.default;
		}
	};

	function lazyView(label, load, set) {
		let pending = null;
		return () => {
			if (!pending) {
				pending = load()
					.then((module) => set(module.default))
					.catch((err) => {
						pending = null;
						console.error(`Loading ${label} failed:`, err);
					});
			}
			return pending;
		};
	}

	const loadCyberChef = lazyView(
		"CyberChef",
		() => import("../lib/tools/cyberchef/CyberChefView.svelte"),
		(view) => (CyberChefView = view),
	);

	const loadExcalidraw = lazyView(
		"Excalidraw",
		() => import("../lib/tools/ExcalidrawView.svelte"),
		(view) => (ExcalidrawView = view),
	);

	$: cyberchefActive = $page.url.pathname === "/cyberchef";
	$: excalidrawActive = $page.url.pathname === "/excalidraw";
	$: if (cyberchefActive && $appState.started) {
		cyberchefVisitedKey = $pagesKey;
		loadCyberChef();
	}
	$: if (excalidrawActive && $appState.started) {
		excalidrawVisitedKey = $pagesKey;
		loadExcalidraw();
	}

	function warmRoute(route) {
		if (route === "/cyberchef") loadCyberChef();
		else if (route === "/excalidraw") loadExcalidraw();
		preloadRoute(route);
	}

	const unregisterInteract = interactActivator.register({
		load: loadInteract,
		show: () => {
			showInteract = true;
		},
		tick,
	});
	onDestroy(unregisterInteract);

	const openInteract = () =>
		interactActivator.activate(() => goToRoute("/interact"));
	const toastStore = getToastStore();
	const modalStore = getModalStore();
	// Go waits for the answer to quit, so the question goes in front of any
	// open modal, and closing it any other way cancels the quit.
	function onQuitQuestion(question) {
		const modal = {
			type: "component",
			component: "QuitQuestion",
			meta: { question },
			response: (response) => {
				const { answer, remember } = quitAnswerOf(response);
				AnswerQuitQuestion(answer, remember).catch((err) =>
					console.error("Answering the quit question failed:", err),
				);
			},
		};
		modalStore.update((queue) => [modal, ...queue]);
	}
	// The Settings icon's update indicator (see settingsIconIndicator).
	$: settingsIndicator = settingsIconIndicator($updateState);
	// Narrow selections so Armory template / Checkpoint editor keystrokes never
	// re-run layout badges, BottomBar projections, or itemContext loads.
	const checkpointItems = select(checkpointStore, (s) => s.items);
	const armoryActiveRuns = select(armoryStore, (s) => s.activeRuns);
	// The Checkpoint icon's intercepted-count badge (see checkpointBadge).
	$: heldBadge = checkpointBadge($checkpointItems.length);
	// The Armory icon's active-runs badge, paused ones included (see armoryBadge).
	$: armoryCounts = activeCountsOf({ activeRuns: $armoryActiveRuns });
	$: runningBadge = armoryBadge(armoryCounts.total, armoryCounts.paused);
	// The Extensions icon's badge: how many wait for approval (see waitingBadge).
	const waitingExtensions = select(extensionsStore, (s) => s.waiting.length);
	$: approvalBadge = waitingBadge($waitingExtensions);
	// The Workshop icon's live Bench hook indicator dot (see workshopIndicator).
	const workshopHook = select(workshopStore, (s) => s.hook);
	$: workshopDot = workshopIndicator($workshopHook);
	// A project opened with extensions that wait says so in one toast, once it shows.
	// The project is passed only so that another one asks again.
	$: if ($appState.started && $connectionStore.phase === "connected" && $connectionStore.loaded) toastWaiting($loadedProject);
	let waitingToast = null;
	function toastWaiting() {
		const waiting = extensionsStore.takeWaiting();
		if (waiting.length) waitingToast = toastJump(toastStore, waitingText(waiting), "Review", reviewWaiting);
	}
	// It goes once none waits: they were approved or removed, or the project was left.
	$: if (!$waitingExtensions && waitingToast) {
		toastStore.close(waitingToast);
		waitingToast = null;
	}
	async function reviewWaiting() {
		await goToRoute("/extensions");
		const next = get(extensionsStore).waiting[0];
		if (!next) return;
		extensionsStore.select(next.id);
		reviewExtension({ store: extensionsStore, modalStore, toastStore }, next.id);
	}
	$: railTileTitles = {
		checkpoint: heldBadge.title,
		armory: runningBadge.title,
		extensions: approvalBadge.title,
		workshop: workshopDot.title,
	};
	$: barBadges = {
		checkpoint: heldBadge.label,
		armory: runningBadge.label,
		extensions: approvalBadge.label,
	};
	$: barDots = {
		workshop: workshopDot.dot,
	};
	$: barDotTitles = {
		workshop: workshopDot.active ? workshopDot.title : "",
	};
	function openRailPage(item) {
		if (item.id === "interact") return openInteract();
		return goToRoute(item.route);
	}
	function toBottomBarItem(item, badges, dots, dotTitles) {
		return {
			id: item.id,
			label: item.label,
			icon: RAIL_ICONS[item.id],
			path: item.route,
			...(badges[item.id] ? { badge: badges[item.id] } : {}),
			...(dots[item.id] ? { dot: dots[item.id] } : {}),
			...(dotTitles[item.id] ? { dotTitle: dotTitles[item.id] } : {}),
			go: () => openRailPage(item),
		};
	}
	$: shownRailPages = visibleRailPages($railPages, { chefShown: $chefShown });
	// Desktop app rail direct pointer drag-and-drop (disabled on mobile/touch).
	const railDragController = createRailDragController();
	let railDrag = null;
	let stopRailDragListeners = () => {};
	let clearSuppressedClickTimer = null;

	function scheduleClearSuppressedClick() {
		clearTimeout(clearSuppressedClickTimer);
		clearSuppressedClickTimer = setTimeout(() => {
			clearSuppressedClickTimer = null;
			railDragController.clearSuppressedClick();
		}, 0);
	}
	function detachRailDragListeners() {
		stopRailDragListeners();
		stopRailDragListeners = () => {};
	}
	function resetRailDrag() {
		detachRailDragListeners();
		clearTimeout(clearSuppressedClickTimer);
		clearSuppressedClickTimer = null;
		railDragController.cancel();
		railDragController.clearSuppressedClick();
		railDrag = null;
	}
	function readRailTileMidpoints() {
		const nodes = document.querySelectorAll(".nav-rail [data-rail-page]");
		return Array.from(nodes, (el) => {
			const rect = el.getBoundingClientRect();
			return rect.top + rect.height / 2;
		});
	}
	function suppressRailClick(event) {
		if (!railDragController.consumeSuppressedClick()) return false;
		clearTimeout(clearSuppressedClickTimer);
		clearSuppressedClickTimer = null;
		event.preventDefault();
		event.stopPropagation();
		return true;
	}
	function startRailTileDrag(event, index) {
		detachRailDragListeners();
		clearTimeout(clearSuppressedClickTimer);
		clearSuppressedClickTimer = null;
		const { started, state } = railDragController.pointerDown({
			fromIndex: index,
			pointerId: event.pointerId,
			clientX: event.clientX,
			clientY: event.clientY,
			button: event.button,
			pointerType: event.pointerType,
			mobile: $mobile,
		});
		if (!started) return;
		const activePointerId = event.pointerId;
		railDrag = state;
		let cachedMidpoints = null;

		const onMove = (moveEvent) => {
			if (moveEvent.pointerId !== activePointerId) return;
			if (!cachedMidpoints) cachedMidpoints = readRailTileMidpoints();
			const { changed, state: nextState } = railDragController.pointerMove({
				pointerId: moveEvent.pointerId,
				clientX: moveEvent.clientX,
				clientY: moveEvent.clientY,
				midpoints: cachedMidpoints,
			});
			if (changed) railDrag = nextState;
		};
		const onUp = (upEvent) => {
			if (upEvent.pointerId !== activePointerId) return;
			const result = railDragController.pointerUp({
				pointerId: upEvent.pointerId,
				fullOrder: get(railOrder),
			});
			detachRailDragListeners();
			railDrag = null;
			if (result.suppressClick) scheduleClearSuppressedClick();
			if (result.nextOrder) {
				saveRailOrder(result.nextOrder).catch((error) =>
					toastError(toastStore, "Error saving rail order", error),
				);
			}
		};
		const onCancel = (cancelEvent) => {
			if (cancelEvent.pointerId !== activePointerId) return;
			const result = railDragController.cancel({ pointerId: cancelEvent.pointerId });
			detachRailDragListeners();
			railDrag = null;
			if (result.suppressClick) scheduleClearSuppressedClick();
		};
		const onKeyDown = (keyEvent) => {
			if (keyEvent.key !== "Escape") return;
			const result = railDragController.cancel();
			if (!result.cancelled) return;
			if (result.wasActive) {
				keyEvent.preventDefault();
				keyEvent.stopPropagation();
			}
			railDrag = null;
			if (!result.suppressClick) {
				detachRailDragListeners();
			} else {
				window.removeEventListener("pointermove", onMove);
				window.removeEventListener("keydown", onKeyDown, true);
			}
		};
		const onBlur = () => {
			const result = railDragController.cancel();
			detachRailDragListeners();
			railDrag = null;
			if (result.suppressClick) scheduleClearSuppressedClick();
		};

		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
		window.addEventListener("keydown", onKeyDown, true);
		window.addEventListener("blur", onBlur);
		stopRailDragListeners = () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onCancel);
			window.removeEventListener("keydown", onKeyDown, true);
			window.removeEventListener("blur", onBlur);
		};
	}
	onDestroy(resetRailDrag);
	function onAppBodyClickCapture(event) {
		if (suppressRailClick(event)) return;
		closeOverlaysForNav(event);
	}
	$: bottomBarSplit = projectBottomBar($railPages, {
		chefShown: $chefShown,
	});
	// The narrow mobile bottom bar's pages (BottomBar.svelte), driven from the
	// resolved rail order: Home + first 4 visible pages in the bar, the rest
	// under More in rail order, followed by Settings.
	$: barPrimary = bottomBarSplit.primary.map((item) =>
		toBottomBarItem(item, barBadges, barDots, barDotTitles),
	);
	$: barMore = [
		...bottomBarSplit.more.map((item) =>
			toBottomBarItem(item, barBadges, barDots, barDotTitles),
		),
		...$extensionInterfaces.map(({ id, name, label, title, icon }) => {
			const tileBadge = interfaceTileBadge(title, $interfaceBadges[id]);
			return {
				id: `extension-${id}`,
				label,
				// Whose page it is, when the label is another name.
				note: title === label ? "" : name,
				icon: interfaceIcon(icon),
				path: interfacePath(id),
				...(tileBadge.label
					? {
							badge: tileBadge.label,
							badgeClass: tileBadge.pillClass,
							badgeTone: tileBadge.tone,
							badgeTestId: `bottom-bar-more-extension-${id}-badge`,
						}
					: {}),
				...(tileBadge.dot
					? { dot: tileBadge.dot, dotTone: tileBadge.tone }
					: {}),
				...(tileBadge.title !== title ? { dotTitle: tileBadge.title } : {}),
				go: () => goToRoute(interfacePath(id)),
			};
		}),
		{
			id: "settings",
			label: "Settings",
			icon: SettingsIcon,
			path: "/settings",
			dot: settingsIndicator ? (settingsIndicator.kind === "dot" ? dotTones[settingsIndicator.tone].dot : "bg-primary-500") : "",
			go: () => goToRoute(settingsPath($updateState)),
		},
	];
	// Each held item's context, for the Checkpoint page and the abandon
	// toast, which shows on any page.
	$: checkpointItemContext.load($checkpointItems);
	let stopAbandonToasts;
	let stopNotifications;
	// Full class names, so Tailwind keeps them.
	const dotTones = {
		success: { dot: "bg-success-500", ping: "bg-success-400" },
		error: { dot: "bg-error-500", ping: "bg-error-400" },
		tertiary: { dot: "bg-tertiary-500", ping: "bg-tertiary-400" },
	};
	const ringRadius = 17;
	const ringLength = 2 * Math.PI * ringRadius;
	const drawerStore = getDrawerStore();
	storePopup.set({
		computePosition,
		autoUpdate,
		offset,
		shift,
		flip,
		arrow,
	});
	const lazyModal = (load, props = {}) => ({ ref: LazyModal, props: { load, ...props } });
	const modalRegistery = {
		Interface: lazyModal(() => import("../lib/components/InterfaceModal.svelte")),
		Project: lazyModal(() => import("../lib/components/ProjectModal.svelte")),
		NewProject: lazyModal(() => import("../lib/components/NewProjectModal.svelte")),
		ExportProject: lazyModal(() => import("../lib/components/ExportProjectModal.svelte")),
		RigSkill: lazyModal(() => import("../lib/components/RigSkillModal.svelte")),
		MenuInput: lazyModal(() => import("../lib/components/MenuModal.svelte")),
		Metadata: lazyModal(() => import("../lib/components/MetadataModal.svelte")),
		// The finding and test case modal (lib/logbook/recordEditor.js).
		LogbookRecord: lazyModal(() => import("../lib/logbook/RecordModal.svelte")),
		SelectTestCase: lazyModal(() => import("../lib/components/LinkRecordModal.svelte"), {
			recordStore: testCaseStore,
			noun: "test case",
			emptyText: "No test cases found.",
		}),
		WebsocketStream: lazyModal(() => import("../lib/messages/MessagesModal.svelte")),
		SelectFinding: lazyModal(() => import("../lib/components/LinkRecordModal.svelte"), {
			recordStore: findingStore,
			noun: "finding",
			emptyText: "No findings found",
		}),
		SelectWordlist: lazyModal(() => import("../lib/components/SelectWordlistModal.svelte")),
		Keybindings: lazyModal(() => import("../lib/components/Keybindings/KeybindingsModal.svelte")),
		Update: lazyModal(() => import("../lib/components/UpdateModal.svelte")),
		UpstreamProxy: lazyModal(() => import("../lib/components/UpstreamProxyModal.svelte")),
		UpstreamProxyCA: lazyModal(() => import("../lib/components/UpstreamProxyCAModal.svelte")),
		UninstallExtension: lazyModal(() => import("../lib/extensions/UninstallModal.svelte")),
		ApproveExtension: lazyModal(() => import("../lib/extensions/ApprovalModal.svelte")),
		RigPairPicker: lazyModal(() => import("../lib/extensions/interface/PairPickerModal.svelte")),
		NewWorkshopRig: lazyModal(() => import("../lib/workshop/NewRigModal.svelte")),
		CompassRule: lazyModal(() => import("../lib/compass/RuleModal.svelte")),
		ExportReport: lazyModal(() => import("../lib/logbook/ExportReview.svelte")),
		Connections: lazyModal(() => import("../lib/connection/ConnectionsModal.svelte")),
		Licences: lazyModal(() => import("../lib/LicencesModal.svelte")),
		// The phone's Ledger Columns sheet (LedgerToolbar.svelte).
		LedgerColumns: lazyModal(() => import("../lib/ledger/ColumnsSheet.svelte")),
		QuitQuestion: lazyModal(() => import("../lib/connection/QuitQuestionModal.svelte")),
	};
	// Text size sizes the root element, so everything in rem follows it.
	// readConfig sets it before startup draws any text. On a phone, the
	// phone's own text size scales it too (lib/systemTextScale.js).
	$: applyTextSize($textSize, $systemTextScale);
	// A first load that takes long offers Retry on the start screen: one
	// read may never answer. Each session's load starts the wait afresh.
	let slowLoad = false;
	let slowLoadTimer = null;
	let slowLoadSession = null;
	// The window's title, project — connection — page (lib/windowTitle.js),
	// follows each. The project shows once this session's has loaded, so a
	// connecting window drops it; the title is set only when it changes.
	$: title = windowTitle({
		project:
			$connectionStore.phase === "connected" && $connectionStore.loaded
				? $loadedProject?.name
				: null,
		connection: $connectionStore.connection?.name,
		page: pageName($page.url.pathname) ?? $extensionInterfaces.find((e) => e.id === interfaceIdOf($page.url.pathname))?.title,
	});
	$: setWindowTitle(title)?.catch?.((err) =>
		console.error("Setting the window title failed:", err),
	);
	// Go keeps where each window is, so New Window opens on this window's
	// connection (window_open.go), and a relaunch reopens it there
	// (window_restore.go). Only a change is reported, and nothing before the
	// store has picked the window's connection. A window opened on a page
	// reports that page until it has gone there, so a relaunch that can't
	// reach the connection doesn't forget it.
	let reportedAt = "";
	let startPagePending = Boolean(startSpec.page);
	$: if (startPagePending && $page.url.pathname === startSpec.page) startPagePending = false;
	$: if ($connectionStore.phase !== "idle")
		reportWindowState(
			$connectionStore.connection.id,
			reopenablePath(startPagePending ? startSpec.page : $page.url.pathname),
		);
	function reportWindowState(connectionId, path) {
		const at = `${connectionId}\n${path}`;
		if (at === reportedAt) return;
		reportedAt = at;
		ReportWindowState(connectionId, path)?.catch?.((err) =>
			console.error("Reporting the window's state failed:", err),
		);
	}
	$: watchSlowLoad($connectionStore.phase, $connectionStore.session);
	function watchSlowLoad(phase, session) {
		if (phase === "connected" && slowLoadSession === session) return;
		clearTimeout(slowLoadTimer);
		slowLoad = false;
		slowLoadSession = phase === "connected" ? session : null;
		if (slowLoadSession !== null) slowLoadTimer = setTimeout(() => (slowLoad = true), SLOW_LOAD_MS);
	}
	onDestroy(() => clearTimeout(slowLoadTimer));
	onMount(() => {
		let stop = () => {};
		let stopped = false;
		const watch = (name) => {
			if (!stopped) stop = watchSystemTextScale(name, (scale) => systemTextScale.set(scale));
		};
		// Android's bridge is there from the first frame, before Go answers.
		if (androidNative) watch("android");
		else platformCheck.then(watch);
		return () => {
			stopped = true;
			stop();
		};
	});
	// Startup reaches the Marasi service (the local instance, started or
	// attached to by the connection store), and carries on once the
	// service's project has loaded. It resolves to that project.
	let stopWaitingForProject = () => {};
	const StartupRoutine2 = new Promise((resolve) => {
		stopWaitingForProject = loadedProject.subscribe(
			(project) => project && resolve(project),
		);
		readConfig()
			.then(() => mobileCheck)
			.then((remoteOnly) =>
				// A connection window starts on the connection it was opened
				// for (lib/startSpec.js), else on the active one.
				connectionStore.start({ remoteOnly, startId: startSpec.connectionId }),
			);
	});
	// With no Marasi CLI, the Connections modal opens by itself on its CLI
	// setup, once per failure (lib/connection/cli.js).
	let cliSetupOffered = false;
	$: if ($connectionStore.phase !== "failed") cliSetupOffered = false;
	$: if (shouldOfferCLISetup($connectionStore, cliSetupOffered)) {
		cliSetupOffered = true;
		openConnections();
	}
	// The start screen says what is missing and offers Install…, and closing
	// the setup, which nothing opened, puts focus there.
	$: noCLI = $connectionStore.phase === "failed" && cliMissing($connectionStore.error);
	// The installed CLI couldn't start Local and isn't the one this app
	// carries: the start screen offers the carried one.
	$: failedCLI = failedStartMismatch({
		connectionState: $connectionStore,
		cli: $localCLIStore.cli,
		carried: $localCLIStore.carried,
	});
	// The app's own update, which needs no connection.
	$: updateAction = startupUpdateAction($connectionStore, $updateState, { slow: slowLoad, mobile: $mobile });
	$: openingUpdate = openingUpdateAction($updateState, { mobile: $mobile });
	let checkingUpdate = false;
	const openUpdatePanel = () => modalStore.trigger(updatePanelModal());
	function runUpdateAction(action) {
		if (action === "open") return openUpdatePanel();
		if (action !== "check") return;
		checkingUpdate = true;
		checkForUpdatesAndShowResult(toastStore, openUpdatePanel).finally(() => (checkingUpdate = false));
	}
	const startupUpdate = () => runUpdateAction(updateAction);
	let connectionsButton = null;
	let setupOpen = false;
	$: if (noCLI && $modalStore[0]) setupOpen = true;
	else if (setupOpen) {
		setupOpen = false;
		if (noCLI) setTimeout(() => document.activeElement === document.body && connectionsButton?.focus(), 250);
	}
	// A phone with nothing paired opens Connections on its pairing, once.
	let pairingOffered = false;
	$: if ($connectionStore.phase === "unpaired" && !pairingOffered) {
		pairingOffered = true;
		openConnections();
	}
	// The start screen's Connections… opens the Connections modal over it,
	// so the researcher can switch before the app has loaded.
	function openConnections() {
		if ($modalStore[0]?.component !== "Connections") modalStore.trigger(connectionsModal());
	}
	// The start screen's Switch project… opens the project picker over it when
	// the running service's project failed to load (or is taking long).
	function openProject() {
		if (!$modalStore[0]) openProjectPicker(toastStore, modalStore);
	}
	// Mobile: modals and drawers leave the rail or bottom bar in view and in
	// use (app.css, overlayIsolation.js). A tap on one of its pages closes
	// the top one as Escape does; if it stays open (it asks about unsaved
	// edits first), the tap goes nowhere. More only opens its sheet.
	const liveNav = () => ($mobile ? ".nav-rail, .bottom-bar, .bottom-bar-backdrop" : null);
	const openOverlays = () => [$modalStore.length, $modalStore[0], $drawerStore.open];
	function closeOverlaysForNav(event) {
		if (!$mobile || !($modalStore.length || $drawerStore.open)) return;
		const tile = event.target?.closest?.(".nav-rail a, .nav-rail button, .bottom-bar button");
		if (!tile || tile.closest(".bottom-bar-more")) return;
		// The Connections tile toggles its modal: with it open, the tap only
		// closes it (left to reopen it, the modal flickered shut and back).
		const togglesConnections =
			$modalStore[0]?.component === "Connections" &&
			Boolean(tile.closest("[data-testid=bottom-bar-connections], [data-testid=connection-tile]"));
		// One at a time, as Escape would, until none is left or one stays.
		for (let i = 0; i < 8 && ($modalStore.length || $drawerStore.open); i++) {
			const before = openOverlays();
			closeTopOverlay();
			if (openOverlays().every((value, j) => value === before[j])) {
				event.preventDefault();
				event.stopPropagation();
				return;
			}
		}
		if (togglesConnections) {
			event.preventDefault();
			event.stopPropagation();
		}
	}
	// The state menu contexts and the shortcut gate are resolved against.
	function shortcutState() {
		const modal = get(modalStore)[0];
		return {
			route: get(page).url.pathname,
			modal: modal?.component ?? null,
			// The Messages modal's kind, from its meta as soon as it opens.
			messagesKind: modal?.component === MESSAGES_MODAL ? kindOf(modal.meta).id : null,
			dialogOpen: Boolean(document.querySelector("dialog[open]")),
			drawer: get(drawerStore),
			ledgerDrawer: drawerKeybindingState(get(ledgerStore)),
			websocketTab: get(websocketTab),
			streamTab: get(streamTab),
			armoryDrawer: get(armoryDrawer),
			checkpointView: get(checkpointView),
			workshopMode: get(workshopMode),
			launchpadTreeFocused: Boolean(document.activeElement?.closest?.("[data-launchpad-tree]")),
			capturing: get(keybindingCapture),
		};
	}
	// A modal triggered with `toggleAction: <menu action id>` closes on that
	// action's current binding (overlayIsolation asks before Escape handling).
	function isModalToggle(event, actionId) {
		return menuDispatcher.isModalToggle(event, actionId, shortcutState());
	}
	let removeMenuShortcuts = () => {};
	// Mobile: a swipe down closes the open modal, drawer or menu.
	onMount(() => {
		let stop = () => {};
		mobileCheck.then((isMobile) => {
			if (isMobile) stop = installSwipeToClose(document, { close: closeTopOverlay, snapshot: openOverlays });
		});
		return () => stop();
	});
	// Android: the system bars' icons follow the app's colour scheme
	// (setLightBars in lib/androidNative.js); $modeCurrent is true in light.
	$: androidNative?.setLightBars(Boolean($modeCurrent));
	// Android: Back asks the page first (MainActivity.handleBack).
	onMount(() => {
		platformCheck.then((name) => {
			if (name !== "android") return;
			window.marasiBack = () =>
				androidBack({
					closeTop: closeTopOverlay,
					askBack: askInterfaceBack,
					historyIndex: history.state?.["sveltekit:history"] ?? 0,
					path: get(page).url.pathname,
					back: () => history.back(),
					home: () => goToRoute("/"),
				});
		});
		return () => delete window.marasiBack;
	});
	onMount(() => {
		// Opens another client (the Marasi CLI, another app) starts while
		// the app is connected: the opening screen follows them, and the
		// connection store loads the opened project after the prompt.
		const stopFollowing = projectStore.follow({
			opened: (path) => connectionStore.followSwitch(path),
			failed: (name) =>
				toastWarning(toastStore, `Couldn't open ${name}`),
		});
		// Renames and deletes on the service, another client's too: the
		// recent projects follow them, and an open Projects re-lists.
		const stopFollowingChanges = projectStore.followChanges();
		const stopReportingDrafts = reportUnsavedDrafts();
		const stopReportingLogbookEdits = reportLogbookEdits();
		const stopReportingToolDocuments = reportOpenToolDocuments();
		const stopToolDocumentsFlush = on(TOOL_DOCUMENTS_FLUSH_EVENT, () => {
			toolDocuments
				.saveBeforeLeaving()
				.catch((err) => console.error("Flushing tool documents failed:", err))
				.finally(() => {
					ToolDocumentsFlushed().catch((err) =>
						console.error("Answering the tool-documents flush failed:", err),
					);
				});
		});
		const onPageHideToolDocuments = () => {
			toolDocuments.saveBeforeLeaving({ timeoutMs: 0 });
		};
		window.addEventListener("pagehide", onPageHideToolDocuments);
		const stopToolDocumentToasts = onRemoteToolDocumentDeleted(({ message, wasOpen }) => {
			if (wasOpen) toastDone(toastStore, message);
		});
		const stopToolDocumentRenameToasts = onRemoteToolDocumentRenamed(({ message }) =>
			toastWarning(toastStore, message),
		);
		const stopReportingWorkshopEdits = reportUnsavedWorkshopEdits();
		const stopReportingWaypointEdits = reportUnsavedWaypointEdits();
		on("update-available", onUpdateAvailable);
		on(QUIT_QUESTION_EVENT, onQuitQuestion);
		on("update-progress", onUpdateProgress);
		on("update-installed", onUpdateInstalled);
		on("update-failed", onUpdateFailed);
		refreshUpdateState();
		applyColourScheme();
		let stopPreloads = () => {};
		StartupRoutine2.then(() => {
			stopWaitingForProject();
			appState.update((s) => ({ ...s, started: true }));
			removeMenuShortcuts = installMenuShortcuts(shortcutState);
			// Warm /ledger immediately and remaining built-in route chunks in idle
			// slices so cold first visits render without waiting on chunk loads.
			// Keep heavy CyberChef/Excalidraw tool bundles deferred until rail hover
			// or focus so startup stays completely uncontended.
			stopPreloads = scheduleRoutePreloads({ preload: preloadRoute });
			// A window opened on a page goes there once its project loads.
			if (startSpec.page)
				goToRoute(reopenablePath(startSpec.page)).catch((err) =>
					console.error("Opening the window's page failed:", err),
				);

			// Marasi dropped a held item because its client left. The
			// toast shows on any page.
			stopAbandonToasts = checkpointStore.onAbandon(
				({ item, editLost }) => {
					const context =
						get(checkpointItemContext)[keyOf(item)];
					showToast(
						toastStore,
						editLost ? "warning" : "neutral",
						abandonText(abandonLabel(item, context), editLost),
					);
				},
			);
			// What extensions notify, on any page too.
			stopNotifications = extensionNotifications.showOn(toastStore, followerFor(toastStore));
		});
		// Touch fixes, on mobile only (lib/touch.js); desktop loads local CLI & carried-CLI info.
		let stopTouch = () => {};
		mobileCheck.then((onMobile) => {
			if (!onMobile) {
				localCLIStore.load();
				return;
			}
			const stopLongPress = installLongPress(window);
			const stopKeyboard = keepKeyboardDown(modalStore, document);
			const stopFollowingKeyboard = followKeyboard(get(platform));
			// Opens the Marasi menu, not over another dialog.
			const stopSwipe = installMenuSwipe(window, modalStore);
			stopTouch = () => {
				stopLongPress();
				stopKeyboard();
				stopFollowingKeyboard();
				stopSwipe();
			};
		});
		return () => {
			stopPreloads();
			stopTouch();
			stopFollowing();
			stopFollowingChanges();
			stopReportingDrafts();
			stopReportingLogbookEdits();
			stopReportingToolDocuments();
			stopToolDocumentsFlush();
			window.removeEventListener("pagehide", onPageHideToolDocuments);
			stopToolDocumentToasts();
			stopToolDocumentRenameToasts();
			stopReportingWorkshopEdits();
			stopReportingWaypointEdits();
			removeMenuShortcuts();
			stopAbandonToasts?.();
			stopNotifications?.();
			off("update-available");
			off(QUIT_QUESTION_EVENT);
			off("update-progress");
			off("update-installed");
			off("update-failed");
		};
	});
	$: document.documentElement.classList.toggle("has-nav-rail", Boolean($appState.started));
	// A page opened by a shortcut can have its tile out of the rail's view.
	$: showRailTile($page.url.pathname);
	const showRailTile = (path) =>
		tick().then(() => {
			const pages = document.querySelector(".nav-rail .app-bar-default");
			const tile = [...(pages?.querySelectorAll("a") ?? [])].find((e) => e.getAttribute("href") === path);
			if (!tile) return;
			// Not scrollIntoView, which stops short of the tile's end in WebKit.
			const [pane, { top, bottom }] = [pages.getBoundingClientRect(), tile.getBoundingClientRect()];
			if (top < pane.top) pages.scrollTop += top - pane.top;
			else if (bottom > pane.bottom) pages.scrollTop += bottom - pane.bottom;
		});
	onDestroy(() => document.documentElement.classList.remove("has-nav-rail"));
</script>

<div
	class="app-frame flex flex-col h-screen safe-area-pad"
	class:has-nav-rail={$appState.started}
	use:isolateOverlays={{ modalStore, drawerStore, toastStore, isModalToggle, live: liveNav, quiet: () => $mobile }}
>
	<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
	<div class="app-body flex flex-1 h-screen" on:click|capture={onAppBodyClickCapture}>
		{#if $appState.started}
			<GlobalMenu />
			{#if $mobile && $chefShown}<SelectionChefButton />{:else if !$mobile}<EditorSelectionMenu />{/if}
			<AppRail
				class="no-select h-full nav-rail border-r border-surface-300-600-token"
				background=""
				aspectRatio="py-2.5 px-1.5"
				width={$mobile ? "w-[var(--mobile-rail-width)]" : "w-[4.75rem]"}
				spacing="space-y-0.5"
			>
				<!-- AppRailTiles -->
				<AppRailAnchor
					regionLabel="!text-2xs !font-semibold leading-tight"
					selected={$page.url.pathname === "/"}
					href="/"
					on:click={(event) => {
						event.preventDefault();
						goToRoute("/");
					}}
					name="Home"
					title="Home"
				>
					<svelte:fragment slot="lead">
						<div
							class="flex justify-center items-center w-full"
						>
							<Logo
								size={$mobile ? "36" : "52"}
								mode={$page.url.pathname ===
									"/" ||
								$modeCurrent
									? "light"
									: "dark"}
								selected={$page.url.pathname ===
									"/"}
							/>
						</div>
					</svelte:fragment>
					<span></span>
				</AppRailAnchor>
				{#each shownRailPages as item, index (item.id)}
					<!-- svelte-ignore a11y-no-static-element-interactions -->
					<div
						class="relative {railDrag?.active && railDrag.fromIndex === index ? 'opacity-50' : ''} {railDrag?.active ? 'cursor-grabbing' : ''}"
						data-rail-page={item.id}
						data-rail-dragging={railDrag?.active && railDrag.fromIndex === index ? "true" : undefined}
						on:pointerenter={() => warmRoute(item.route)}
						on:focusin={() => warmRoute(item.route)}
						on:pointerdown={(event) => startRailTileDrag(event, index)}
						on:dragstart|preventDefault
					>
						{#if railDrag?.active && railDrag.dropSlot === index}
							<div
								class="pointer-events-none absolute inset-x-1 -top-px z-10 h-0.5 bg-primary-500"
								data-testid="rail-drop-indicator"
								aria-hidden="true"
							></div>
						{/if}
						<AppRailAnchor
							regionLabel="!text-2xs !font-semibold leading-tight"
							selected={$page.url.pathname === item.route}
							href={item.route}
							on:click={(event) => {
								event.preventDefault();
								openRailPage(item);
							}}
							name={item.label}
							title={railTileTitles[item.id] ?? item.label}
							draggable="false"
						>
							<svelte:fragment slot="lead">
								<div
									class="{item.id === 'checkpoint' || item.id === 'armory' || item.id === 'extensions' || item.id === 'workshop' ? 'relative ' : ''}flex justify-center items-center w-full"
								>
									<svelte:component this={RAIL_ICONS[item.id]} size="20" />
									{#if item.id === "checkpoint" && heldBadge.label}
										<span
											class="badge-icon variant-filled-primary pointer-events-none absolute left-1/2 -top-1.5 ml-1 h-auto min-w-[1.125rem] w-auto px-1 py-px text-3xs leading-none ring-2 ring-surface-50 dark:ring-surface-800"
											data-testid="checkpoint-badge"
											aria-label="{heldBadge.label} intercepted"
										>{heldBadge.label}</span>
									{:else if item.id === "armory" && runningBadge.label}
										<span
											class="badge-icon variant-filled-primary pointer-events-none absolute left-1/2 -top-1.5 ml-1 h-auto min-w-[1.125rem] w-auto px-1 py-px text-3xs leading-none ring-2 ring-surface-50 dark:ring-surface-800"
											data-testid="armory-badge"
											aria-label={runningBadge.text}
										>{runningBadge.label}</span>
									{:else if item.id === "extensions" && approvalBadge.label}
										<span
											class="badge-icon variant-filled-primary pointer-events-none absolute left-1/2 -top-1.5 ml-1 h-auto min-w-[1.125rem] w-auto px-1 py-px text-3xs leading-none ring-2 ring-surface-50 dark:ring-surface-800"
											data-testid="extensions-badge"
											aria-label={approvalBadge.title}
										>{approvalBadge.label}</span>
									{:else if item.id === "workshop" && workshopDot.active}
										<span
											class="pointer-events-none absolute left-1/2 -top-1 ml-2 h-2.5 w-2.5 rounded-full ring-2 ring-surface-50 dark:ring-surface-800 {workshopDot.dot}"
											data-testid="workshop-hook-dot"
											aria-hidden="true"
										></span>
										<span class="sr-only">Bench hook active</span>
									{/if}
								</div>
							</svelte:fragment>
							<span>{item.label}</span>
						</AppRailAnchor>
						{#if railDrag?.active && index === shownRailPages.length - 1 && railDrag.dropSlot === shownRailPages.length}
							<div
								class="pointer-events-none absolute inset-x-1 -bottom-px z-10 h-0.5 bg-primary-500"
								data-testid="rail-drop-indicator"
								aria-hidden="true"
							></div>
						{/if}
					</div>
				{/each}
				<!-- The extensions' interfaces, by name, after the app's own pages.
				     Each has the rail's own width (less its border): a tile's
				     grid would grow to its label, and take every tile with it. -->
				{#each $extensionInterfaces as { id, label, title, icon } (id)}
					{@const tileBadge = interfaceTileBadge(title, $interfaceBadges[id])}
					<div
						class={$mobile ? "w-[calc(var(--mobile-rail-width)-1px)]" : "w-[calc(4.75rem-1px)]"}
						data-testid="interface-tile"
						data-interface-id={id}
					>
						<AppRailAnchor
							regionLabel="!text-2xs !font-semibold leading-tight max-w-full truncate"
							selected={$page.url.pathname === interfacePath(id)}
							href={interfacePath(id)}
							on:click={(event) => {
								event.preventDefault();
								goToRoute(interfacePath(id));
							}}
							name={label}
							title={tileBadge.title}
						>
							<svelte:fragment slot="lead">
								<div class="relative flex justify-center items-center w-full">
									<svelte:component this={interfaceIcon(icon)} size="20" />
									{#if tileBadge.label}
										<span
											class="badge-icon {tileBadge.pillClass} pointer-events-none absolute left-1/2 -top-1.5 ml-1 h-auto min-w-[1.125rem] w-auto px-1 py-px text-3xs leading-none tabular-nums ring-2 ring-surface-50 dark:ring-surface-800"
											data-testid="interface-badge"
											data-tone={tileBadge.tone}
											aria-label={tileBadge.ariaLabel}
										>{tileBadge.label}</span>
									{:else if tileBadge.dot}
										<span
											class="pointer-events-none absolute left-1/2 -top-1 ml-2 h-2.5 w-2.5 rounded-full ring-2 ring-surface-50 dark:ring-surface-800 {tileBadge.dot}"
											data-testid="interface-badge-dot"
											data-tone={tileBadge.tone}
											aria-hidden="true"
										></span>
									{/if}
								</div>
							</svelte:fragment>
							<span>{label}</span>
						</AppRailAnchor>
					</div>
				{/each}
				<svelte:fragment slot="trail">
					<ConnectionRailTile />
					<!-- The Color Scheme tile flips light and dark, as ⌘U and the
					     bottom bar's tile do. A labelled sun or moon, so it never
					     reads as the Settings gear below it. -->
					<button
						type="button"
						class="flex w-full flex-col items-center gap-1 py-2 text-2xs font-semibold leading-tight hover:bg-primary-500/10"
						title="Color Scheme: {$modeCurrent ? 'Light' : 'Dark'}"
						aria-label="Color Scheme: {$modeCurrent ? 'light' : 'dark'}"
						data-testid="color-scheme-tile"
						on:click={() => setLightMode(!$modeCurrent)}
					>
						{#if $modeCurrent}<Sun size={20} />{:else}<Moon size={20} />{/if}
						<span class="rail-label">{$modeCurrent ? "Light" : "Dark"}</span>
					</button>
					<!-- The Settings icon carries the update indicator: a dot for
					     an update waiting (green when available, red after a
					     failure, tertiary and pulsing for a restart), a ring filling with its download. While an
					     update waits, the icon opens Settings → Updates. -->
					<AppRailAnchor
						regionLabel="!text-2xs !font-semibold leading-tight"
						selected={$page.url.pathname ===
							"/settings"}
						on:pointerenter={() => preloadRoute("/settings")}
						on:focusin={() => preloadRoute("/settings")}
						href={settingsPath($updateState)}
						on:click={(event) => {
							event.preventDefault();
							goToRoute(settingsPath($updateState));
						}}
						name="Settings"
						title={settingsIndicator
							? `Settings · ${updateIndicatorLabel($updateState)}`
							: "Settings"}
					>
						<div
							class="relative flex justify-center items-center w-full"
						>
							<SettingsIcon size="20" />
							{#if settingsIndicator?.kind === "ring"}
								<svg
									class="pointer-events-none absolute h-8 w-8 -rotate-90 {settingsIndicator.spinning
										? 'animate-spin'
										: ''}"
									viewBox="0 0 40 40"
									aria-hidden="true"
								>
									<circle
										cx="20"
										cy="20"
										r={ringRadius}
										fill="none"
										stroke-width="3"
										class={settingsIndicator.spinning
											? "stroke-primary-500"
											: "stroke-surface-300 dark:stroke-surface-600"}
									/>
									<!-- Downloading: the arc is the progress. Verifying and
									     installing: the ring is full, and a brighter quarter
									     arc spins round it. -->
									<circle
										cx="20"
										cy="20"
										r={ringRadius}
										fill="none"
										stroke-width="3"
										stroke-linecap="round"
										class="{settingsIndicator.spinning
											? 'stroke-primary-200'
											: 'stroke-primary-500'} transition-[stroke-dashoffset]"
										stroke-dasharray={ringLength}
										stroke-dashoffset={settingsIndicator.spinning
											? ringLength * 0.75
											: ringLength *
												(1 -
													settingsIndicator.percent /
														100)}
									/>
								</svg>
							{:else if settingsIndicator?.kind === "dot"}
								<span
									class="pointer-events-none absolute right-4 -top-1 flex h-3 w-3"
									aria-hidden="true"
								>
									{#if settingsIndicator.pulse}
										<span
											class="absolute inline-flex h-full w-full animate-ping rounded-full {dotTones[settingsIndicator.tone].ping} opacity-75"
										></span>
									{/if}
									<span
										class="relative inline-flex h-3 w-3 rounded-full ring-2 ring-surface-50 dark:ring-surface-800 {dotTones[settingsIndicator.tone].dot}"
									></span>
								</span>
							{/if}
						</div>
					</AppRailAnchor>
				</svelte:fragment>
			</AppRail>

			<!-- Content area -->
			<div id="content" class="flex flex-1 flex-col overflow-hidden">
				<div class="flex-none"><ConnectionBanner /></div>
				<!-- The pages take what the banner leaves, and scroll on their own. -->
				<div class="min-h-0 flex-1 overflow-auto">
					<!-- The service has another project open than the pages show, or
					     Marasi is stopped: they stay visible but read-only until the
					     banner's Load it or Start. -->
					<div
						class="contents"
						class:held-pages={pagesHeld($connectionStore.phase)}
						inert={pagesHeld($connectionStore.phase)}
						data-testid="pages"
					>
						{#key $pagesKey}
							<slot />
							{#if CyberChefView && cyberchefVisitedKey === $pagesKey}
								<div class="h-full min-h-0" class:hidden={!cyberchefActive}>
									<svelte:component this={CyberChefView} active={cyberchefActive} />
								</div>
							{/if}
							{#if ExcalidrawView && excalidrawVisitedKey === $pagesKey}
								<div class="h-full min-h-0" class:hidden={!excalidrawActive}>
									<svelte:component this={ExcalidrawView} active={excalidrawActive} />
								</div>
							{/if}
							<InterfacePages path={$page.url.pathname} />
						{/key}
					</div>
					{#if Interact && showInteract}
						<svelte:component this={Interact} />
					{/if}
				</div>
			</div>
			{#if $mobile}
				<BottomBar primary={barPrimary} more={barMore} onConnections={openConnections} />
			{/if}
		{:else if !$opening}
			<div
				class="flex items-center w-full h-full justify-center"
			>
				<div class="flex flex-col items-center">
					<Logo
						size="128"
						mode={$modeCurrent ? "light" : "dark"}
					/>
					<p class="text-xs text-center" data-testid="connection-status">
						{startupText($connectionStore) ?? $appState.message}
					</p>
					{#if $connectionStore.phase === "failed" && outdatedVersion($connectionStore.error) !== null}
						<div class="mt-2 max-w-md">
							<OutdatedInstance error={$connectionStore.error} centred />
						</div>
					{:else if $connectionStore.phase === "failed" && !noCLI}
						<p class="mt-2 max-w-md px-4 text-xs text-center opacity-70 break-words">
							{connectionErrorText($connectionStore.error)}
						</p>
						{#if failedCLI}
							<div class="mt-3 max-w-md">
								<CLIMismatch mismatch={failedCLI} startFailed />
							</div>
						{/if}
					{:else if $connectionStore.phase === "connected" && $connectionStore.cliMismatch}
						<div class="mt-2 max-w-md">
							<CLIMismatch mismatch={$connectionStore.cliMismatch} />
						</div>
					{:else if $connectionStore.phase === "connected" && $startupPart}
						<p class="mt-2 text-xs text-center opacity-70" data-testid="startup-part">
							{$startupPart.label}
						</p>
					{/if}
					{#if startupOffersConnections($connectionStore.phase)}
						<div class="mt-3 flex flex-wrap justify-center gap-2">
							{#if startupOffersRetry($connectionStore, slowLoad) && outdatedVersion($connectionStore.error) === null}
								<button
									type="button"
									class="btn btn-sm {noCLI || failedCLI ? neutralVariant($modeCurrent) : primaryVariant($modeCurrent)}"
									on:click={() => connectionStore.retry()}
								>
									Retry
								</button>
							{/if}
							{#if startupOffersContinue($connectionStore)}
								<button
									type="button"
									class="btn btn-sm {neutralVariant($modeCurrent)}"
									data-testid="startup-continue"
									on:click={() => connectionStore.continueProject()}
								>
									Continue with {projectName($connectionStore.project)}
								</button>
							{/if}
							{#if startupOffersProjectSwitch($connectionStore, slowLoad)}
								<button
									type="button"
									class="btn btn-sm {neutralVariant($modeCurrent)}"
									data-testid="startup-switch-project"
									on:click={openProject}
								>
									Switch project…
								</button>
							{/if}
							<button
								type="button"
								bind:this={connectionsButton}
								class="btn btn-sm {noCLI ? primaryVariant($modeCurrent) : neutralVariant($modeCurrent)}"
								data-testid="startup-connections"
								on:click={openConnections}
							>
								{noCLI ? "Install…" : "Connections…"}
							</button>
							{#if updateAction}
								<button
									type="button"
									class="btn btn-sm {neutralVariant($modeCurrent)}"
									disabled={checkingUpdate}
									title={updateAction === "open" ? updateIndicatorLabel($updateState) : undefined}
									data-testid="startup-update"
									on:click={startupUpdate}
								>
									{checkingUpdate ? "Checking…" : updateAction === "open" ? "Update app…" : "Check for updates…"}
								</button>
							{/if}
						</div>
					{/if}
				</div>
			</div>
		{/if}
	</div>
</div>
{#if $appState.started}
	<AppDrawer />
{/if}
<!-- The opening screen covers the app rather than replacing it, so the open
     project's pages stay mounted, exactly as they were, if the open fails. -->
{#if $opening && $openingShown}
	<div data-covers-page class="fixed inset-0 z-[998] overflow-auto bg-surface-50-900-token safe-area-pad">
		<OpeningScreen
			state={$opening}
			browse={filePickerShown($connectionStore.connection)}
			updateAction={openingUpdate}
			{checkingUpdate}
			on:stay={() => stayInProject(toastStore, modalStore)}
			on:switch={openProject}
			on:retry={() => retryOpen(toastStore, modalStore)}
			on:connections={openConnections}
			on:checkUpdates={() => runUpdateAction(openingUpdate)}
			on:open={(event) => openProjectFile({ path: event.detail }, toastStore, modalStore)}
			on:browse={() =>
				OpenFileDialog()
					.then((path) => {
						if (path) openProjectFile(path, toastStore, modalStore);
					})
					.catch((err) =>
						console.error("Opening the file dialog failed:", err),
					)}
		/>
	</div>
{/if}
<!-- Bottom-right toasts would cover the Keybindings modal's Save button;
     while it is open they show at the top, over its title. Every toast is
     one width and sits on the body text size (text-xs, set in app.css), all
     in rem, so Text size scales it; its colour comes from its kind
     (lib/toasts.js). -->
<Toast
	position={$modalStore[0]?.component === "Keybindings" ? "t" : "br"}
	width="w-[24rem] max-w-full"
	padding="px-3 py-2"
	spacing="space-x-3"
	buttonAction={`btn btn-sm min-w-[5rem] flex-none text-xs ${primaryVariant($modeCurrent)}`}
	buttonDismiss="btn-icon h-6 w-6 flex-none text-xs opacity-70 hover:opacity-100"
/>
<!-- The built-in confirm, alert and prompt dialogs take the type scale the
     component modals use: a text-base title, text-sm body and btn-sm buttons. -->
<Modal
	components={modalRegistery}
	background="bg-surface-50 dark:bg-surface-800 text-surface-900-50-token"
	spacing="space-y-3"
	regionHeader="text-base font-bold"
	regionBody="max-h-[200px] overflow-hidden text-sm"
	buttonPositive={$modeCurrent
		? "btn-sm variant-ghost-primary border-0 ring-0"
		: "btn-sm variant-filled-primary"}
	buttonNeutral={`btn-sm ${neutralVariant($modeCurrent)}`}
/>

<style>
	.held-pages > :global(*) {
		opacity: 0.6;
	}
	:global(.snackbar-wrapper) {
		z-index: 1000 !important;
	}
	:global(html:not(.dark) .modal-backdrop) {
		background-color: rgb(15 23 42 / 0.12) !important;
	}
	:global(html:not(.dark) .modal-prompt-input) {
		color: rgb(var(--color-surface-900)) !important;
	}
	:global(.dark .modal-prompt-input) {
		background-color: rgb(var(--color-surface-700)) !important;
	}
	/* The rail still scrolls when its tiles overflow it, but without a
	   scrollbar: one would take its width from the tiles and clip labels. */
	:global(.nav-rail) {
		/* Its own width, also where a font makes a label wider than that. */
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: auto minmax(0, 1fr) auto;
		overflow: hidden;
	}
	/* Only the pages scroll: Connections, the Color Scheme and Settings stay
	   at the bottom, however many extensions have a tile. */
	:global(.nav-rail .app-bar-default) {
		overflow-x: hidden;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: none;
	}
	:global(.nav-rail [data-rail-page] .app-rail-label) {
		display: flex;
		justify-content: center;
	}
	:global(.nav-rail .app-bar-default::-webkit-scrollbar) {
		display: none;
	}

	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* The mobile app rail: icons only, 48pt wide (the layout sets the width and a
	   smaller logo). Each tile keeps its name as its title. Settings draws its
	   icon in the label slot, so a label with an icon stays. */
	:global(html.mobile .nav-rail .app-rail-label:not(:has(svg))),
	:global(html.mobile .nav-rail .rail-label) {
		display: none;
	}
	/* The mobile frame: every page runs the full height, under the home
	   indicator too (the frame's bottom inset is dropped, and the body no
	   longer overflows the screen when a page, such as Compass, is taller).
	   Only the app rail's tiles move in, clear of the screen's curved corners,
	   as the drawer rail does when maximised. */
	:global(html.mobile .app-frame) {
		padding-bottom: 0;
	}
	:global(html.mobile .app-body) {
		height: auto;
		min-height: 0;
		overflow: hidden;
	}
	/* With the rail in view the frame drops its top inset and the page takes
	   it instead (pulling the rail up into the frame's padding would be
	   clipped by the body, as in portrait). The rail takes it too, above its
	   first tile, so the status bar never draws over a selected Home tile
	   (an Android tablet in landscape). The bottom inset is inside the last
	   tile, so a selected Settings tile fills to the screen's edge. Either
	   end's icon stays clear of the curved corner: where the top inset is
	   0 (an iPhone in landscape), the first tile pads itself. */
	:global(html.mobile .app-frame.has-nav-rail) {
		padding-top: 0;
	}
	:global(html.mobile .app-frame.has-nav-rail #content) {
		margin-top: var(--safe-top);
	}
	:global(html.mobile .nav-rail) {
		padding-top: var(--safe-top);
	}
	:global(html.mobile .nav-rail .app-bar-default > .app-rail-anchor:first-child > .app-rail-wrapper) {
		padding-top: calc(0.625rem + max(0.75rem - var(--safe-top), 0px));
	}
	:global(html.mobile .nav-rail .app-bar-trail > .app-rail-anchor:last-child > .app-rail-wrapper) {
		padding-bottom: calc(0.625rem + max(var(--safe-bottom), 1rem));
	}
	/* The mobile rail: a tap goes straight to the page, with no grey tap flash
	   and no hover tint left on the tile (a touch screen's hover sticks after
	   the tap). The selected tile keeps its colour. */
	:global(html.mobile .nav-rail),
	:global(html.mobile .nav-rail *) {
		-webkit-tap-highlight-color: transparent;
	}
	:global(html.mobile .nav-rail .bg-primary-hover-token:hover:not(.bg-primary-active-token)) {
		background-color: transparent;
	}
	@media (max-width: 40rem) {
		:global(html.mobile .nav-rail) {
			display: none;
		}
		:global(html.mobile .app-body) {
			flex-direction: column;
		}
		:global(html.mobile .app-body > #content) {
			min-height: 0;
			margin-left: var(--safe-left);
			margin-right: var(--safe-right);
		}
		:global(html.mobile .app-frame) {
			padding-left: 0;
			padding-right: 0;
		}
	}
</style>
