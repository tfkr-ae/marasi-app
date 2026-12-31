<script context="module">
	// Process-lifetime build metadata; read once instead of re-invoking Go on every visit.
	let cachedBuildInfo = null;
</script>

<script>
	// Settings, one section at a time. The sections list is styled like
	// Marasi menu entries; each setting is a row with its name and help on
	// the left and its control in one fixed-width column on the right, so
	// inputs, buttons and switches line up. Lists are tables with the add
	// row underneath.
	import { Binary, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Chrome, Compass, FileType, Gauge, Globe, GripVertical, Highlighter, Info, Keyboard, Network, Palette, Pencil, RefreshCw, Replace, Search, Wrench, X } from "lucide-svelte";
	import {
		GetMarasiConfig,
		SetFlag,
		ToggleFlag,
		GetChromePaths,
		AddChromePath,
		DeleteChromePath,
		GetChromeProfiles,
		AddChromeProfile,
		DeleteChromeProfile,
		GetBuildInfo,
		GetUpdateSettings,
		SetAutomaticUpdateChecks,
	} from "../../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
	import {
		keybindingState,
		paneWrap,
		prettify,
		marasiConfig,
		waypoints,
	} from "../../stores";
	import {
		getModalStore,
		getToastStore,
		SlideToggle,
		modeCurrent,
	} from "@skeletonlabs/skeleton";
	import { onDestroy, onMount, tick } from "svelte";
	import { projectData } from "../../stores/projectData.js";
	import { settingsSection } from "../../lib/settingsSection.js";
	import { recallSettings, rememberSettings, settingsView } from "../../lib/settingsMemory.js";
	import GlobalScopeSection from "../../lib/compass/GlobalScopeSection.svelte";
	import RigSkillSection from "../../lib/extensions/RigSkillSection.svelte";
	import RigTrustSection from "../../lib/extensions/RigTrustSection.svelte";
	import MachineLimitsSection from "../../lib/components/MachineLimitsSection.svelte";
	import ProtoSchemasSection from "../../lib/protoSchemas/ProtoSchemasSection.svelte";
	import { page } from "$app/stores";
	import { wrapStartsOn } from "../../lib/lineWrap.js";
	import { setLightMode } from "../../lib/lightMode.js";
	import { TEXT_SIZES } from "../../lib/textSize.js";
	import { WINDOW_TABS, windowTabsFrom, windowTabsShown } from "../../lib/windowTabs.js";
	import { setTextSize, textSize } from "../../stores/textSizeStore.js";
	import { goto } from "$app/navigation";
	import {
		channelSwitchNotice,
		showsUpdateIndicator,
		updatePanelModal,
		updateStatusLine,
	} from "../../lib/updates.js";
	import {
		checkForUpdatesAndShowResult,
		reinstallLatestRelease,
		setUpdateChannel,
		updateState,
	} from "../../stores/updateStore";
	import { chromeError } from "../../lib/globalActions.js";
	import { toastDone, toastError } from "../../lib/toasts.js";
	import { confirmModal } from "../../lib/modals.js";
	import { neutralVariant, primaryVariant } from "../../lib/launchpad/format.js";
	import { connectionStore } from "../../stores/connectionStore.js";
	import { IOS_ONLY_SECTIONS, MOBILE_HIDDEN_SECTIONS, mobile, mobileCheck, phoneWidth, platform, windowsShown } from "../../lib/platform.js";
	import { swipePanes } from "../../lib/paneSwipe.js";
	import { followChromeConfig } from "../../lib/chromeConfigEvents.js";
	import { service } from "../../lib/service/index.js";
	import { isSuperseded } from "../../lib/service/errors.js";
	import { get } from "svelte/store";
	import {
		highlightPalette,
		resetHighlights,
		saveHighlights,
	} from "../../stores/highlightsStore.js";
	import {
		railOrder,
		railOrderIsDefault,
		railPages,
		resetRailOrder,
		saveRailOrder,
	} from "../../stores/railOrderStore.js";
	import { reorderRailOrder } from "../../lib/railOrder.js";
	import { resetWorkspaceLayout, workspaceLayoutIsDefault } from "../../stores/workspaceLayoutStore.js";
	import { createRailDragController } from "../../lib/railDrag.js";
	import { RAIL_ICONS } from "../../lib/railIcons.js";
	import { railSlotDefaultBinding } from "../../lib/keybindings/catalog.js";
	import { formatBinding } from "../../lib/keybindings/keys.js";
	import { platformFromDesktopOS } from "../../lib/keybindings/platform.js";
	import { launchpadStore } from "../../stores/launchpadStore";
	import { ledgerStore } from "../../stores/ledgerStore";
	import { select } from "../../lib/storeSelect.js";
	import { groupBuilding, jobLabel, jobsStore, jobStatus } from "../../stores/jobsStore";
	import {
		selectionWarning,
		upstreamAddress,
		upstreamProxyStore,
	} from "../../stores/upstreamProxyStore.js";
	import {
		exclusionGroups,
	} from "../../lib/ledger/contentTypes.js";
	import { SOURCES } from "../../lib/ledger/sources.js";
	import {
		defaultHiddenHeaders,
		effectiveHiddenHeaders,
		hasProjectHiddenHeaders,
		hiddenHeadersEnabled,
		hiddenHeadersStore,
		setHiddenHeadersEnabled,
	} from "../../stores/hiddenHeadersStore.js";
	import { SEEDED_HIDDEN_HEADERS, headerRuleList } from "../../lib/hiddenHeadersRules.js";
	const toastStore = getToastStore();
	const modalStore = getModalStore();

	const allSections = [
		{ id: "appearance", name: "Appearance", hint: "Text size, theme and app rail", icon: Palette },
		{ id: "editing", name: "Keyboard & Editor", hint: "Shortcuts, Vim, syntax", icon: Keyboard },
		{ id: "listener", name: "Listener", hint: "Default interface and port", icon: Globe },
		{ id: "waypoints", name: "Waypoints", hint: "Host overrides", icon: Replace },
		{ id: "scope", name: "Scope", hint: "Global rules for every project", icon: Compass },
		{ id: "browser", name: "Browser", hint: "Chrome paths and profiles", icon: Chrome },
		{ id: "upstream", name: "Upstream Proxy", hint: "Route traffic through a proxy", icon: Network },
		{ id: "highlights", name: "Highlights", hint: "Colours and labels", icon: Highlighter },
		{ id: "content-types", name: "Hidden", hint: "What the Ledger hides", icon: FileType },
		{ id: "protobuf", name: "Protobuf Schemas", hint: "Read gRPC messages by field name", icon: Binary },
		{ id: "extensions", name: "Rigging", hint: "Agent skill, approvals and scripts", icon: RAIL_ICONS.extensions },
		{ id: "limits", name: "Limits", hint: "Message sizes and storage", icon: Gauge },
		{ id: "maintenance", name: "Maintenance", hint: "Background jobs and rebuilds", icon: Wrench },
		{ id: "updates", name: "Updates", hint: "Marasi App", icon: RefreshCw },
		{ id: "about", name: "About", hint: "Version and build", icon: Info },
	];
	const listed = (on) =>
		allSections
			.filter(({ id }) => (on === "desktop" || !MOBILE_HIDDEN_SECTIONS.has(id)) && (on === "ios" || !IOS_ONLY_SECTIONS.has(id)))
			.map((entry) => {
				if (entry.id !== "extensions") return entry;
				if (on === "ios") return { ...entry, hint: "Rig interfaces and approvals" };
				if (on === "android") return { ...entry, hint: "Approved rigs and Checkpoint scripts" };
				return entry;
			});
	$: sections = listed($platform);
	const syntaxModes = [
		["disabled", "Disabled"],
		["auto", "Auto"],
		["enabled", "Enabled"],
	];
	const channels = [
		["release", "Release"],
		["nightly", "Nightly"],
	];
	// Settings opens where the researcher left it (lib/settingsMemory.js).
	const recalled = settingsView(
		recallSettings(),
		listed(get(platform)).map((entry) => entry.id),
	);
	let section = recalled.section;
	// Narrow screens (a phone, the iPhone Duo folded) show the sections list
	// or one section, as iOS Settings does: choosing a section slides it in,
	// and Back or a right swipe slides back to the list (the .settings-body
	// track below).
	let listing = recalled.listing;
	// Whether a section has been opened, so a left swipe on the list can
	// return to it.
	let opened = recalled.opened;
	// The protobuf schema whose detail Settings → Protobuf Schemas shows, or
	// null for its list.
	let protoSchemaOpen = recalled.schema;
	// Whether Settings → Protobuf Schemas shows its add pane.
	let protoSchemaAdding = recalled.adding;
	// The open section's component when it has its own levels (bind:this),
	// with back() stepping up one of them and `sectionBackTo` naming where
	// that goes (ProtoSchemasSection's add pane and detail).
	let sectionNav = null;
	let sectionBackTo = null;
	// The scrolling sections list and section, whose scroll is remembered.
	let navEl;
	let sectionEl;
	$: rememberSettings({
		section,
		opened,
		listing,
		schema: protoSchemaOpen,
		adding: protoSchemaAdding,
	});
	onMount(async () => {
		await tick();
		if (navEl) navEl.scrollTop = recalled.listScroll;
		if (sectionEl) sectionEl.scrollTop = recalled.sectionScroll;
	});
	// Back, at phone width: one level up inside the section, else to the list.
	function back() {
		if (!sectionNav?.back()) listing = true;
	}
	// At phone width the list and the open section sit side by side on a
	// track that follows the finger: a right swipe on the section slides
	// back to the list, as iOS's edge swipe does, and a left swipe on the
	// list slides into the section last opened. A swipe that starts in a
	// field keeps moving the caret.
	$: pager = {
		index: listing ? 0 : 1,
		count: opened ? 2 : 1,
		enabled: () => $phoneWidth,
		takes: (dx, target) =>
			!target?.closest?.("input, textarea, select, [contenteditable]") && (dx > 0 ? !listing : listing && opened),
		onChange: (next) => (next === 0 ? back() : (listing = false)),
	};
	// ?section=<id> opens a section, as the update panel's link to the
	// Channel setting does. Choosing a section puts it in the URL, so that
	// link switches section even after the researcher moved to another one.
	$: requested = settingsSection(
		$page.url.searchParams.get("section"),
		sections.map((entry) => entry.id),
	);
	let openedHref = null;
	$: if (requested && $page.url.href !== openedHref) openRequested(requested, $page.url.href);
	function openRequested(id, href) {
		openedHref = href;
		if (id !== section) {
			protoSchemaOpen = null;
			protoSchemaAdding = false;
			if (sectionEl) sectionEl.scrollTop = 0;
		}
		section = id;
		sectionBackTo = null;
		listing = false;
		opened = true;
	}
	function selectSection(id) {
		// Reopening the section last opened from the phone's list keeps it as
		// it was; anything else starts the section afresh.
		if (id !== section || !($phoneWidth && listing)) {
			protoSchemaOpen = null;
			protoSchemaAdding = false;
			sectionBackTo = null;
			if (sectionEl) sectionEl.scrollTop = 0;
		}
		section = id;
		listing = false;
		opened = true;
		goto(`?section=${id}`, { replaceState: true, noScroll: true, keepFocus: true });
	}

	let targetHost = "";
	let override = "";
	let selected = "";
	let selectedOS = "";
	let selectedPath = "";
	let selectedProfile = "";
	let chromePaths = [];
	let chromeProfiles = [];
	let buildInfo = cachedBuildInfo;
	// The update settings (Go UpdateSettings), null until read.
	let updateSettings = null;
	let automaticChecks = false;
	// Settings → Hidden's one content-type box: it filters the list, and Enter adds
	// what it holds when that is a new type/subtype or type/*.
	let contentTypeFind = "";
	// Settings → Keyboard & Editor's hidden headers box and scope ("app" | "project").
	let hiddenHeaderFind = "";
	let hiddenHeaderScope = "app";
	const projectLoadedForHeaders = hiddenHeadersStore.projectLoaded;
	$: if (!$projectLoadedForHeaders && hiddenHeaderScope === "project") hiddenHeaderScope = "app";
	$: activeHiddenHeaders = hiddenHeaderScope === "project" ? $effectiveHiddenHeaders : $defaultHiddenHeaders;
	$: hiddenHeaderList = headerRuleList(activeHiddenHeaders, hiddenHeaderFind);
	$: defaultHiddenHeadersAtSeed =
		$defaultHiddenHeaders.length === SEEDED_HIDDEN_HEADERS.length &&
		$defaultHiddenHeaders.every((item, i) => item === SEEDED_HIDDEN_HEADERS[i]);

	// The app default content-type exclusion, which every project follows
	// until it keeps its own list from the Ledger's Hidden menu.
	const defaultExclusion = select(ledgerStore, (state) => state.defaultExclusion ?? []);
	// Null until read, so a toggle can't save over a default it hasn't seen.
	const defaultSources = select(ledgerStore, (state) => state.defaultSources);
	$: contentTypeList = exclusionGroups($defaultExclusion, contentTypeFind);

	$: primary = primaryVariant($modeCurrent);
	// Home's Open Project button: the app's neutral style.
	$: neutral = neutralVariant($modeCurrent);
	// Square, the height of a btn-sm beside it.
	$: iconButton = `btn btn-sm h-8 w-8 shrink-0 p-0 ${primary}`;
	const tableField =
		"input h-8 w-full border-0 py-1 text-sm ring-0 focus:border-0 focus:ring-0";
	const row =
		"settings-row flex items-center justify-between gap-8 py-3 border-b border-surface-300 dark:border-surface-600";
	const control = "settings-control flex w-80 shrink-0";

	$: keybindingSummary = (() => {
		const config = $keybindingState?.config;
		const active = config?.profiles?.find(
			(profile) => profile.id === config.activeProfile,
		);
		if (!active) return "Factory shortcuts";
		const count = config.profiles.length;
		return `${active.name} profile active · ${count} profile${count === 1 ? "" : "s"}`;
	})();

	function openKeybindings() {
		modalStore.trigger({ type: "component", component: "Keybindings" });
	}
	function flagSaveFailed(err) {
		console.error("Saving app setting failed:", err);
		toastError(toastStore, "Setting not saved");
		GetMarasiConfig()
			.then((config) => {
				if (config) marasiConfig.set(config);
			})
			.catch(() => {});
	}
	function setFlag(name, value) {
		SetFlag(name, value)
			.then((config) => {
				marasiConfig.set(config);
			})
			.catch(flagSaveFailed);
	}
	// Choosing a Line wrapping mode turns wrapping on for the request and the
	// response, or off for Disabled, as a launch does. Prettify's does the same.
	function setWrapMode(value) {
		SetFlag("wrap_mode", value)
			.then((config) => {
				marasiConfig.set(config);
				paneWrap.setDefault(wrapStartsOn(config.WrapMode));
			})
			.catch(flagSaveFailed);
	}
	function togglePrettifyDefault() {
		ToggleFlag("prettify")
			.then((config) => {
				marasiConfig.set(config);
				prettify.setDefault(config.Prettify);
			})
			.catch(flagSaveFailed);
	}
	function toggleVimMode() {
		ToggleFlag("vim_enabled")
			.then((config) => {
				marasiConfig.set(config);
			})
			.catch(flagSaveFailed);
	}
	// Saving adds the waypoint, or updates the one the project has for the host.
	function saveWaypoint() {
		waypoints
			.save(targetHost, override)
			.then(() => {
				targetHost = "";
				override = "";
				selected = "";
			})
			.catch(waypointFailed("Waypoint not saved"));
	}
	function deleteWaypoint(host) {
		waypoints.remove(host).catch(waypointFailed("Waypoint not deleted"));
	}
	const waypointFailed = (message) => (err) => {
		// A connection switch stopped it: nothing to report.
		if (isSuperseded(err)) return;
		console.error(`${message}:`, err);
		toastError(toastStore, message);
	};
	function addChromePath() {
		AddChromePath(selectedPath, selectedOS)
			.then((paths) => {
				chromePaths = paths;
				selectedPath = "";
				selectedOS = "";
			})
			.catch(chromeError(toastStore, "Error adding path"));
	}
	function deleteChromePath(path) {
		DeleteChromePath(path.Path, path.OS)
			.then((paths) => {
				chromePaths = paths;
			})
			.catch(chromeError(toastStore, "Error deleting path"));
	}
	function addChromeProfile() {
		AddChromeProfile(selectedProfile)
			.then((profiles) => {
				chromeProfiles = profiles;
			})
			.catch((error) =>
				chromeError(
					toastStore,
					String(error).includes("already exists")
						? "Profile already exists"
						: "Error creating profile",
				)(error),
			);
		selectedProfile = "";
	}
	function deleteChromeProfile(profile) {
		DeleteChromeProfile(profile)
			.then((profiles) => {
				chromeProfiles = profiles;
			})
			.catch(chromeError(toastStore, "Error deleting profile"));
	}

	// Each change saves all 8 app highlights, so the form mirrors the file.
	function saveHighlight(number, change) {
		const next = $highlightPalette.map((h) => ({ color: h.color, label: h.appLabel ?? "" }));
		next[number - 1] = { ...next[number - 1], ...change };
		saveHighlights(next).catch((error) => toastError(toastStore, "Error saving highlights", error));
	}
	function confirmResetHighlights() {
		modalStore.trigger(
			confirmModal({
				title: "Reset highlights?",
				body: "Restores the default colours and clears every app-wide label. Project labels are kept.",
				response: (ok) => {
					if (!ok) return;
					resetHighlights().catch((error) => toastError(toastStore, "Error resetting highlights", error));
				},
			}),
		);
	}

	// Settings → Appearance: App rail order (Up/Down buttons, pointer drag, and Reset).
	$: keybindingPlatform = platformFromDesktopOS($marasiConfig.DesktopOS);
	let railOrderListEl = null;
	const railDragController = createRailDragController();
	let railDrag = null;
	let stopRailDragListeners = () => {};

	function moveRailRow(fromIndex, toIndex) {
		const next = reorderRailOrder($railOrder, fromIndex, toIndex);
		saveRailOrder(next).catch((error) => toastError(toastStore, "Error saving rail order", error));
	}

	// Settings → Appearance: Workspace layout puts every dock and drawer back
	// at its default size, and Advanced off unless the Launchpad refuses.
	function handleResetWorkspaceLayout() {
		const kept = launchpadStore.setAdvanced(false);
		if (kept) toastDone(toastStore, `Advanced stays on: ${kept}`);
		resetWorkspaceLayout().catch((error) => toastError(toastStore, "Error resetting layout", error));
	}

	function handleResetRailOrder() {
		resetRailOrder().catch((error) => toastError(toastStore, "Error resetting rail order", error));
	}

	function detachRailDragListeners() {
		stopRailDragListeners();
		stopRailDragListeners = () => {};
	}

	function stopRailRowDrag() {
		detachRailDragListeners();
		railDragController.cancel();
		railDragController.clearSuppressedClick();
		railDrag = null;
	}

	function readRailRowMidpoints() {
		const rows = railOrderListEl?.querySelectorAll("[data-rail-order-item]") ?? [];
		return Array.from(rows, (el) => {
			const rect = el.getBoundingClientRect();
			return rect.top + rect.height / 2;
		});
	}

	function startRailRowDrag(event, index) {
		if (event.target?.closest?.("button, a, input, select, textarea")) return;
		detachRailDragListeners();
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
			if (!cachedMidpoints) cachedMidpoints = readRailRowMidpoints();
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
			railDragController.clearSuppressedClick();
			railDrag = null;
			if (result.nextOrder) {
				saveRailOrder(result.nextOrder).catch((error) =>
					toastError(toastStore, "Error saving rail order", error),
				);
			}
		};
		const onCancel = (cancelEvent) => {
			if (cancelEvent.pointerId !== activePointerId) return;
			railDragController.cancel({ pointerId: cancelEvent.pointerId });
			detachRailDragListeners();
			railDragController.clearSuppressedClick();
			railDrag = null;
		};
		const onKeyDown = (keyEvent) => {
			if (keyEvent.key !== "Escape") return;
			const result = railDragController.cancel();
			if (!result.cancelled) return;
			if (result.wasActive) {
				keyEvent.preventDefault();
				keyEvent.stopPropagation();
			}
			detachRailDragListeners();
			railDragController.clearSuppressedClick();
			railDrag = null;
		};
		const onBlur = () => {
			railDragController.cancel();
			detachRailDragListeners();
			railDragController.clearSuppressedClick();
			railDrag = null;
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

	onDestroy(stopRailRowDrag);

	function saveDefaultExclusion(types) {
		ledgerStore.saveDefaultExclusion(types).catch((error) => {
			toastError(toastStore, "Error saving the default content types", error);
			ledgerStore.loadDefaultExclusion().catch(() => {});
		});
	}
	function toggleDefaultSource(id) {
		const hidden = $defaultSources.includes(id) ? $defaultSources.filter((s) => s !== id) : [...$defaultSources, id];
		ledgerStore.saveDefaultSources(hidden).catch((error) => {
			toastError(toastStore, "Error saving the default sources", error);
			ledgerStore.loadDefaultSources().catch(() => {});
		});
	}
	function addDefaultContentType() {
		if (!contentTypeList.addable) return;
		saveDefaultExclusion([...$defaultExclusion, contentTypeList.addable]);
		contentTypeFind = "";
	}
	function saveHiddenHeadersList(next) {
		const op =
			hiddenHeaderScope === "project"
				? hiddenHeadersStore.saveProject(next)
				: hiddenHeadersStore.saveDefault(next);
		op.catch((error) => {
			toastError(toastStore, "Error saving hidden headers", error);
		});
	}
	function addHiddenHeader() {
		if (!hiddenHeaderList.addable) return;
		saveHiddenHeadersList([...activeHiddenHeaders, hiddenHeaderList.addable]);
		hiddenHeaderFind = "";
	}
	function removeHiddenHeader(rule) {
		saveHiddenHeadersList(activeHiddenHeaders.filter((item) => item !== rule));
	}
	function resetHiddenHeaders() {
		const op =
			hiddenHeaderScope === "project"
				? hiddenHeadersStore.resetProject()
				: hiddenHeadersStore.resetDefault();
		op.catch((error) => {
			toastError(toastStore, "Error resetting hidden headers", error);
		});
	}

	// Settings → Upstream Proxy. The list is this machine's and the selection
	// the open project's; reading again on each visit shows edits another
	// instance made.
	let upstreamName = "";
	let upstreamURL = "";
	let upstreamCA = "";
	let checkTarget = "https://example.com";
	$: if (section === "upstream") {
		upstreamProxyStore.load().catch((error) => toastError(toastStore, "Error reading upstream proxies", error));
	}
	$: upstreamWarning = selectionWarning($upstreamProxyStore);
	$: upstreamOptionsKey = JSON.stringify([
		$upstreamProxyStore.items.map((item) => item.name),
		$upstreamProxyStore.selected,
		$upstreamProxyStore.configured,
	]);
	function chooseUpstreamCA() {
		modalStore.trigger({
			type: "component",
			component: "UpstreamProxyCA",
			meta: { ca: upstreamCA },
			response: (ca) => {
				if (typeof ca === "string") upstreamCA = ca;
			},
		});
	}
	function addUpstreamProxy() {
		upstreamProxyStore
			.add(upstreamName.trim(), upstreamURL.trim(), upstreamCA.trim())
			.then(() => {
				upstreamName = "";
				upstreamURL = "";
				upstreamCA = "";
			})
			.catch((error) => toastError(toastStore, "Error adding upstream proxy", error));
	}
	function useUpstreamProxy(name) {
		upstreamProxyStore.use(name).catch((error) => {
			toastError(toastStore, "Error choosing upstream proxy", error);
			upstreamProxyStore.load().catch(() => {});
		});
	}
	function editUpstreamProxy(item) {
		modalStore.trigger({
			type: "component",
			component: "UpstreamProxy",
			meta: { name: item.name, address: upstreamAddress(item), hasCA: item.has_ca },
		});
	}
	// Removing the selected entry keeps the selection, so the project's
	// requests fail closed: ask first.
	function removeUpstreamProxy(name) {
		const remove = () =>
			upstreamProxyStore.remove(name).catch((error) => toastError(toastStore, "Error removing upstream proxy", error));
		if (name !== $upstreamProxyStore.selected) {
			remove();
			return;
		}
		modalStore.trigger(
			confirmModal({
				title: `Remove ${name}?`,
				body: "This project uses it. Its requests fail until you choose another.",
				buttonTextConfirm: "Remove",
				response: (ok) => ok && remove(),
			}),
		);
	}

	// Rebuilding resets the job and redoes it over every pair; the notices
	// show until it finishes.
	const rebuilds = {
		index: {
			title: "Rebuild the search index?",
			body: "Marasi indexes every pair again, which can take a while on a large project. Text matches may be incomplete until it finishes.",
		},
		sitemap: {
			title: "Rebuild the sitemap?",
			body: "Marasi places every pair in the sitemap again. Sitemap counts may be low until it finishes.",
		},
	};
	function confirmRebuild(group) {
		modalStore.trigger(
			confirmModal({
				...rebuilds[group],
				buttonTextConfirm: "Rebuild",
				response: (ok) => {
					if (!ok) return;
					jobsStore.rebuild(group).catch((error) => toastError(toastStore, "Error starting the rebuild", error));
				},
			}),
		);
	}
	$: if (section === "maintenance") jobsStore.refresh();

	// Turns automatic update checks on or off; on failure the switch goes back.
	function setAutomaticChecks(on) {
		SetAutomaticUpdateChecks(on)
			.then((settings) => {
				updateSettings = settings;
				automaticChecks = settings.AutomaticChecks;
			})
			.catch((error) => {
				automaticChecks = !on;
				toastError(toastStore, "Error saving automatic update checks", error);
			});
	}

	// Switches the Channel. Switching to nightly checks at once: an update
	// opens the details panel, anything else is a toast.
	let switchingChannel = false;
	function chooseChannel(channel) {
		if (switchingChannel || updateSettings?.Channel === channel) return;
		switchingChannel = true;
		setUpdateChannel(channel)
			.then((change) => {
				updateSettings = change.Settings;
				const notice = channelSwitchNotice(change, buildInfo);
				if (notice) {
					toastStore.trigger(notice);
				} else {
					modalStore.trigger(updatePanelModal());
				}
			})
			.catch((error) => toastError(toastStore, "Error switching channel", error))
			.finally(() => (switchingChannel = false));
	}

	// Settings → Updates' Check runs "Check for updates…": an update opens the
	// details panel; otherwise a toast says why there is none.
	let checking = false;
	function checkNow() {
		if (checking) return;
		checking = true;
		checkForUpdatesAndShowResult(toastStore, () => modalStore.trigger(updatePanelModal())).finally(
			() => (checking = false),
		);
	}

	// "Reinstall latest release": Go shows the warning about newer projects,
	// then installs; the panel opens to offer Restart now, or the failure.
	let reinstalling = false;
	function reinstall() {
		if (reinstalling) return;
		reinstalling = true;
		reinstallLatestRelease()
			.then((result) => {
				if (result.Outcome === "installed") {
					// The reinstalled release follows the release channel.
					GetUpdateSettings().then((settings) => (updateSettings = settings));
				}
				if (result.Outcome === "installed" || result.Outcome === "failed") {
					modalStore.trigger(updatePanelModal());
				}
			})
			.catch((error) => toastError(toastStore, "Could not reinstall the latest release", error))
			.finally(() => (reinstalling = false));
	}

	onMount(() => {
		projectData.ensureLoaded("waypoints").catch((error) => {
			console.error("Reading waypoints failed:", error);
		});
		ledgerStore.loadDefaultExclusion().catch((error) => {
			console.error("Reading the default content types failed:", error);
		});
		ledgerStore.loadDefaultSources().catch((error) => {
			console.error("Reading the default sources failed:", error);
		});
		if (!cachedBuildInfo) {
			GetBuildInfo().then((info) => {
				cachedBuildInfo = info;
				buildInfo = info;
			});
		}
		GetUpdateSettings()
			.then((settings) => {
				updateSettings = settings;
				automaticChecks = settings.AutomaticChecks;
			})
			.catch((error) => toastError(toastStore, "Error reading the update settings", error));
		// The iOS app has no Chrome (and no Browser section).
		mobileCheck.then((onMobile) => {
			if (onMobile) return;
			readChromePaths();
			readChromeProfiles();
		});
		// `marasi chrome …` on this machine changes the same file.
		return followChromeConfig(service.on, {
			connectionKind: () => get(connectionStore).connection.kind,
			onPaths: readChromePaths,
			onProfiles: readChromeProfiles,
		});
	});

	function readChromePaths() {
		GetChromePaths()
			.then((paths) => {
				chromePaths = paths;
			})
			.catch(chromeError(toastStore, "Error reading Chrome paths"));
	}

	function readChromeProfiles() {
		GetChromeProfiles()
			.then((profiles) => {
				chromeProfiles = profiles;
			})
			.catch(chromeError(toastStore, "Error reading Chrome profiles"));
	}
</script>

<div
	class="settings-page no-select flex h-full min-h-0 flex-col p-4 text-sm text-surface-900-50-token"
	class:settings-listing={listing}
>
	<header class="settings-header mb-4 flex items-baseline gap-3">
		<h2 class="text-base font-bold">Marasi Settings</h2>
		{#if buildInfo}
			<span
				class="font-mono text-sm"
				class:text-primary-500={buildInfo.Channel === "nightly"}
				class:text-success-500={buildInfo.Channel === "release"}
				class:opacity-60={buildInfo.Channel === "dev"}
			>
				{buildInfo.Version}
			</span>
		{/if}
	</header>

	<div
		class="settings-body flex min-h-0 flex-1 border-t border-surface-300 dark:border-surface-600"
		style="--pane-index: {listing ? 0 : 1}"
		use:swipePanes={pager}
	>
		<nav
			bind:this={navEl}
			class="settings-nav w-64 shrink-0 overflow-y-auto border-r border-surface-300 py-2 dark:border-surface-600"
			aria-label="Settings sections"
			inert={($phoneWidth && !listing) || undefined}
			on:scroll={() => rememberSettings({ listScroll: navEl.scrollTop })}
		>
			<!-- The title rides with the list at phone width, so it slides
			     away with it rather than popping out above the section. -->
			<header class="settings-nav-header mb-2 items-baseline gap-3 border-b border-surface-300 px-3 pb-3 dark:border-surface-600">
				<h2 class="text-base font-bold">Marasi Settings</h2>
				{#if buildInfo}
					<span
						class="font-mono text-sm"
						class:text-primary-500={buildInfo.Channel === "nightly"}
						class:text-success-500={buildInfo.Channel === "release"}
						class:opacity-60={buildInfo.Channel === "dev"}
					>
						{buildInfo.Version}
					</span>
				{/if}
			</header>
			{#each sections as entry}
				<button
					type="button"
					class="flex w-full items-center gap-3 border-l-4 px-3 py-2 text-left hover:bg-surface-200 focus:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-surface-700 {section ===
					entry.id
						? 'border-primary-500 bg-surface-200 dark:bg-surface-700'
						: 'border-transparent'}"
					aria-current={section === entry.id ? "true" : undefined}
					on:click={() => selectSection(entry.id)}
				>
					<svelte:component this={entry.icon} size={16} class="shrink-0 opacity-80" />
					<span class="flex min-w-0 flex-1 flex-col">
						<span>{entry.name}</span>
						<span class="text-xs opacity-70">{entry.hint}</span>
					</span>
					<ChevronRight size={16} class="settings-chevron shrink-0 opacity-50" />
				</button>
			{/each}
		</nav>

		<section
			bind:this={sectionEl}
			class="settings-section min-w-0 flex-1 overflow-y-auto px-6 py-4"
			inert={($phoneWidth && listing) || undefined}
			on:scroll={() => rememberSettings({ sectionScroll: sectionEl.scrollTop })}
		>
			<button type="button" class="settings-back mb-2 items-center gap-1 text-sm text-primary-500" on:click={back}>
				<ChevronLeft size={16} />{sectionBackTo ?? "Settings"}
			</button>
			{#if section === "appearance"}
				<h3 class="text-sm font-bold">Appearance</h3>
				<div class={row}>
					<p>Text size</p>
					<!-- Styled as the Channel picker. -->
					<div class="{control} text-sm" role="radiogroup" aria-label="Text size">
						{#each TEXT_SIZES as size}
							<button
								type="button"
								role="radio"
								aria-checked={$textSize === size}
								class="flex-1 px-3 py-1 {$textSize === size
									? primary
									: 'bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600'}"
								on:click={() => setTextSize(size)}>{size.label}</button
							>
						{/each}
					</div>
				</div>
				<div class={row}>
					<p>Dark mode</p>
					<div class="{control} justify-end">
						<SlideToggle
							name="dark-mode"
							label="Dark mode"
							active="bg-primary-500"
							checked={!$modeCurrent}
							on:change={(event) => setLightMode(!event.currentTarget.checked)}
						/>
					</div>
				</div>
				{#if windowTabsShown($windowsShown, $marasiConfig.DesktopOS)}
					<div class={row}>
						<div>
							<p>Open windows as tabs</p>
							<p class="text-xs opacity-70">Applies to new windows.</p>
						</div>
						<div class="{control} text-sm" role="radiogroup" aria-label="Open windows as tabs" data-testid="window-tabs">
							{#each WINDOW_TABS as [value, label]}
								<button
									type="button"
									role="radio"
									aria-checked={windowTabsFrom($marasiConfig.WindowTabs) === value}
									class="flex-1 whitespace-nowrap px-3 py-1 {windowTabsFrom($marasiConfig.WindowTabs) === value
										? primary
										: 'bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600'}"
									on:click={() => setFlag("window_tabs", value)}>{label}</button
								>
							{/each}
						</div>
					</div>
				{/if}
				<div class={row}>
					<div>
						<p>Workspace layout</p>
						<p class="text-xs opacity-70">Sidebar widths and drawer heights are kept between restarts.</p>
					</div>
					<div class="{control} justify-end">
						<button
							type="button"
							class="btn btn-sm shrink-0 {neutral}"
							disabled={$workspaceLayoutIsDefault}
							data-testid="workspace-layout-reset"
							on:click={handleResetWorkspaceLayout}>Reset to default layout</button
						>
					</div>
				</div>
				<div class="mt-6">
					<div class="flex items-baseline justify-between gap-4">
						<div>
							<h4 class="text-sm font-bold">App rail order</h4>
							<p class="text-xs opacity-70">
								Reorder the built-in pages below Home in the app rail, Go to menu, and mobile bottom bar.
							</p>
						</div>
						<button
							type="button"
							class="btn btn-sm shrink-0 {neutral}"
							disabled={$railOrderIsDefault}
							data-testid="rail-order-reset"
							on:click={handleResetRailOrder}>Reset to default order</button
						>
					</div>
					<div
						class="mt-3 border-t border-surface-300 dark:border-surface-600"
						role="list"
						aria-label="App rail order"
						data-testid="rail-order-list"
						bind:this={railOrderListEl}
					>
						{#each $railPages as item, index (item.id)}
							{@const defaultBinding = railSlotDefaultBinding(item, index, keybindingPlatform)}
							{@const defaultShortcut = defaultBinding ? formatBinding(defaultBinding, keybindingPlatform) : ""}
							<div
								role="listitem"
								data-rail-order-item={item.id}
								class="relative flex items-center justify-between gap-4 border-b border-surface-300 py-2 dark:border-surface-600 {railDrag?.active && railDrag.fromIndex === index
									? 'opacity-50'
									: ''} {railDrag?.active ? 'cursor-grabbing' : !$mobile ? 'cursor-grab' : ''}"
								on:pointerdown={(event) => startRailRowDrag(event, index)}
								on:dragstart|preventDefault
							>
								{#if railDrag?.active && railDrag.dropSlot === index}
									<div
										class="pointer-events-none absolute inset-x-0 -top-px z-10 h-0.5 bg-primary-500"
										aria-hidden="true"
									></div>
								{/if}
								<div class="flex min-w-0 items-center gap-3">
									{#if !$mobile}
										<GripVertical size={15} class="shrink-0 opacity-40" aria-hidden="true" />
									{/if}
									<span class="flex h-5 w-5 shrink-0 items-center justify-center opacity-80">
										<svelte:component this={RAIL_ICONS[item.id]} size="16" />
									</span>
									<span class="truncate text-sm">{item.label}</span>
								</div>
								<div class="flex shrink-0 items-center gap-3">
									{#if defaultShortcut}
										<kbd
											class="inline-flex items-center justify-center border border-surface-300 bg-surface-100 px-1.5 py-0.5 font-mono text-xs font-medium leading-none text-surface-900 dark:border-surface-500 dark:bg-surface-700 dark:text-white"
											data-testid="rail-order-shortcut">{defaultShortcut}</kbd
										>
									{:else}
										<span class="text-xs opacity-50" data-testid="rail-order-shortcut">No default</span>
									{/if}
									<div class="flex items-center gap-1">
										<button
											type="button"
											class="btn btn-sm h-7 w-7 shrink-0 p-0 {neutral}"
											aria-label="Move {item.label} up"
											title="Move {item.label} up"
											disabled={index === 0}
											on:click={() => moveRailRow(index, index - 1)}
										>
											<ChevronUp size={15} />
										</button>
										<button
											type="button"
											class="btn btn-sm h-7 w-7 shrink-0 p-0 {neutral}"
											aria-label="Move {item.label} down"
											title="Move {item.label} down"
											disabled={index === $railPages.length - 1}
											on:click={() => moveRailRow(index, index + 1)}
										>
											<ChevronDown size={15} />
										</button>
									</div>
								</div>
								{#if railDrag?.active && index === $railPages.length - 1 && railDrag.dropSlot === $railPages.length}
									<div
										class="pointer-events-none absolute inset-x-0 -bottom-px z-10 h-0.5 bg-primary-500"
										aria-hidden="true"
									></div>
								{/if}
							</div>
						{/each}
					</div>
				</div>
			{:else if section === "editing"}
				<h3 class="text-sm font-bold">Keyboard & Editor</h3>
				<div class={row}>
					<div>
						<p>Keybindings</p>
						<p class="text-xs opacity-70">{keybindingSummary}</p>
					</div>
					<div class={control}>
						<button type="button" class="btn btn-sm w-full {primary}" on:click={openKeybindings}
							>Configure Keybindings</button
						>
					</div>
				</div>
				<div class={row}>
					<div>
						<p>Vim mode</p>
						<p class="text-xs opacity-70">Vim keys in every code editor</p>
					</div>
					<div class="{control} justify-end">
						<SlideToggle
							name="vim-enabled"
							label="Vim mode"
							active="bg-primary-500"
							bind:checked={$marasiConfig.VimEnabled}
							on:change={toggleVimMode}
						/>
					</div>
				</div>
				<div class={row}>
					<div>
						<p>Syntax highlighting</p>
						<p class="text-xs opacity-70">
							Auto skips body highlighting over 75,000 characters
						</p>
					</div>
					<div class="{control} grid grid-cols-3 text-sm" role="radiogroup" aria-label="Syntax highlighting">
						{#each syntaxModes as [value, label]}
							<button
								type="button"
								role="radio"
								aria-checked={$marasiConfig.SyntaxMode === value}
								class="btn btn-sm !border-0 !ring-0 {$marasiConfig.SyntaxMode === value
									? 'variant-filled-primary'
									: 'variant-soft-primary !text-surface-900 dark:!text-surface-50'}"
								on:click={() => setFlag("syntax_mode", value)}>{label}</button
							>
						{/each}
					</div>
				</div>
				<div class={row}>
					<div>
						<p>Line wrapping</p>
						<p class="text-xs opacity-70">
							Auto leaves a line over 100,000 characters unwrapped
						</p>
					</div>
					<div class="{control} grid grid-cols-3 text-sm" role="radiogroup" aria-label="Line wrapping">
						{#each syntaxModes as [value, label]}
							<button
								type="button"
								role="radio"
								aria-checked={$marasiConfig.WrapMode === value}
								class="btn btn-sm !border-0 !ring-0 {$marasiConfig.WrapMode === value
									? 'variant-filled-primary'
									: 'variant-soft-primary !text-surface-900 dark:!text-surface-50'}"
								on:click={() => setWrapMode(value)}>{label}</button
							>
						{/each}
					</div>
				</div>
				<div class={row}>
					<div>
						<p>Prettify</p>
						<p class="text-xs opacity-70">Lay out request and response bodies on indented lines</p>
					</div>
					<div class="{control} justify-end">
						<SlideToggle
							name="prettify"
							label="Prettify"
							active="bg-primary-500"
							bind:checked={$marasiConfig.Prettify}
							on:change={togglePrettifyDefault}
						/>
					</div>
				</div>
				<div class={row}>
					<div>
						<p>Hide noisy headers</p>
						<p class="text-xs opacity-70">
							Collapse matching HTTP headers in read-only and editable pair editors without modifying the raw message
						</p>
					</div>
					<div class="{control} justify-end">
						<SlideToggle
							name="hide-noisy-headers"
							label="Hide noisy headers"
							active="bg-primary-500"
							checked={$hiddenHeadersEnabled}
							on:change={(event) => {
								setHiddenHeadersEnabled(event.currentTarget.checked).catch((error) => {
									toastError(toastStore, "Failed to save hidden headers setting", error);
								});
							}}
						/>
					</div>
				</div>
				<div class="py-3" id="settingsHiddenHeadersSection">
					<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
						<div>
							<p class="font-semibold">Hidden header rules</p>
							<p class="text-xs opacity-70">
								{#if hiddenHeaderScope === "project"}
									{#if $hasProjectHiddenHeaders}
										This project uses its own list instead of the app default.
									{:else}
										Following the app default. Adding or removing a rule saves a list for this project.
									{/if}
								{:else}
									Applied to both requests and responses. Exact names or prefix wildcards like <code class="font-mono">sec-fetch-*</code>.
								{/if}
							</p>
						</div>
						<div class="flex items-stretch gap-2 max-sm:w-full">
							{#if $projectLoadedForHeaders}
								<div class="flex border border-surface-300 dark:border-surface-600 text-xs" role="tablist" aria-label="Hidden header scope">
									<button
										type="button"
										role="tab"
										aria-selected={hiddenHeaderScope === "app"}
										class="px-2.5 py-1 {hiddenHeaderScope === 'app'
											? 'bg-primary-500 text-white font-semibold'
											: 'opacity-70 hover:opacity-100'}"
										on:click={() => (hiddenHeaderScope = "app")}>App default</button
									>
									<button
										type="button"
										role="tab"
										aria-selected={hiddenHeaderScope === "project"}
										class="flex items-center gap-1.5 border-l border-surface-300 dark:border-surface-600 px-2.5 py-1 {hiddenHeaderScope === 'project'
											? 'bg-primary-500 text-white font-semibold'
											: 'opacity-70 hover:opacity-100'}"
										on:click={() => (hiddenHeaderScope = "project")}
									>
										<span>This project</span>
										{#if $hasProjectHiddenHeaders}
											<span class="h-1.5 w-1.5 rounded-full {hiddenHeaderScope === 'project' ? 'bg-white' : 'bg-primary-500'}" aria-hidden="true"></span>
										{/if}
									</button>
								</div>
							{/if}
							{#if hiddenHeaderScope === "project"}
								<button
									type="button"
									class="btn btn-sm max-sm:ml-auto {neutral}"
									disabled={!$hasProjectHiddenHeaders}
									on:click={resetHiddenHeaders}>Reset to app default</button
								>
							{:else}
								<button
									type="button"
									class="btn btn-sm max-sm:ml-auto {neutral}"
									disabled={defaultHiddenHeadersAtSeed}
									on:click={resetHiddenHeaders}>Reset to defaults</button
								>
							{/if}
						</div>
					</div>
					<div class="flex items-stretch gap-2">
						<div class="input-group input-group-divider h-8 flex-1 grid-cols-[auto_minmax(0,1fr)]">
							<div class="input-group-shim"><Search size={15} /></div>
							<input
								id="settingsNewHiddenHeader"
								type="text"
								placeholder="Filter, or add a header (sec-fetch-* or etag)"
								class="h-full py-0 font-mono text-sm"
								spellcheck="false"
								autocomplete="off"
								bind:value={hiddenHeaderFind}
								on:keydown={(e) => {
									if (e.key === "Enter") addHiddenHeader();
									if (e.key === "Escape") hiddenHeaderFind = "";
								}}
							/>
						</div>
						<button
							type="button"
							class="btn btn-sm shrink-0 {primary}"
							disabled={!hiddenHeaderList.addable}
							on:click={addHiddenHeader}
							>{hiddenHeaderList.addable ? `Add ${hiddenHeaderList.addable}` : "Add"}</button
						>
					</div>
					<p class="mt-1.5 text-xs opacity-60" id="settingsHiddenHeaderCount">
						{#if hiddenHeaderList.exists}
							Already hidden.
						{:else if hiddenHeaderList.invalid}
							Enter a header name or prefix wildcard (e.g. sec-fetch-*).
						{:else if hiddenHeaderFind.trim()}
							{hiddenHeaderList.shown} of {hiddenHeaderList.total} match.{hiddenHeaderList.addable
								? ` Enter adds ${hiddenHeaderList.addable}.`
								: ""}
						{:else}
							{hiddenHeaderList.total} {hiddenHeaderList.total === 1 ? "rule" : "rules"} configured.
						{/if}
					</p>
					<ul id="settingsHiddenHeadersList" class="mt-2 columns-[16rem] gap-x-8">
						{#each hiddenHeaderList.items as rule (rule)}
							<li
								data-header-rule={rule}
								class="group flex break-inside-avoid items-center justify-between gap-2 border-b border-surface-300/60 py-1 pl-1 dark:border-surface-600/60"
							>
								<span class="truncate font-mono text-sm" title={rule}>{rule}</span>
								<button
									type="button"
									class="p-0.5 opacity-40 hover:bg-surface-300 hover:opacity-100 group-hover:opacity-80 dark:hover:bg-surface-600"
									title="Remove {rule}"
									aria-label="Remove {rule}"
									on:click={() => removeHiddenHeader(rule)}
									><X size={14} /></button
								>
							</li>
						{:else}
							{#if !hiddenHeaderFind.trim()}
								<li class="text-xs opacity-60">No headers hidden.</li>
							{/if}
						{/each}
					</ul>
				</div>
			{:else if section === "listener"}
				<h3 class="text-sm font-bold">Listener</h3>
				<p class="text-xs opacity-70">
					Used when Marasi starts. Change the running listener from the dashboard.
				</p>
				<div class={row}>
					<div>
						<p>Default interface</p>
						<p class="text-xs opacity-70">Address the proxy listens on</p>
					</div>
					<div class={control}>
						<input
							class="input h-8 w-full py-1 text-sm"
							type="text"
							placeholder="Listener"
							aria-label="Default interface"
							bind:value={$marasiConfig.DefaultAddress}
							on:change={(event) => setFlag("default_address", event?.target?.value)}
						/>
					</div>
				</div>
				<div class={row}>
					<div>
						<p>Default port</p>
						<p class="text-xs opacity-70">Port the proxy listens on</p>
					</div>
					<div class={control}>
						<input
							class="input h-8 w-full py-1 text-sm"
							type="text"
							placeholder="Listener"
							aria-label="Default port"
							bind:value={$marasiConfig.DefaultPort}
							on:change={(event) => setFlag("default_port", event?.target?.value)}
						/>
					</div>
				</div>
			{:else if section === "waypoints"}
				<h3 class="text-sm font-bold">Waypoints</h3>
				<p class="mb-4 text-xs opacity-70">Send traffic for a host to a different host:port.</p>
				<div class="table-container">
					<table class="table table-dense">
						<thead>
							<tr>
								<th class="w-[40%]">Host</th>
								<th class="w-[40%]">Override</th>
								<th class="w-[20%]"></th>
							</tr>
						</thead>
						<tbody>
							{#each Object.keys($waypoints) as host}
								<tr class="[&>td]:!align-middle">
									<td class="font-mono">{host}</td>
									<td class="font-mono">{$waypoints[host]}</td>
									<td class="text-center">
										<div class="flex items-center justify-center space-x-2">
											<button
												type="button"
												class={iconButton}
												title="Edit"
												on:click={() => {
													selected = host;
													targetHost = host;
													override = $waypoints[host];
												}}><Pencil size={15} /></button
											>
											<button
												type="button"
												class={iconButton}
												title="Delete"
												on:click={() => deleteWaypoint(host)}><X size={15} /></button
											>
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
						<tfoot>
							<tr>
								<td>
									<input
										type="text"
										placeholder="Enter host (host:port)"
										class={tableField}
										bind:value={targetHost}
									/>
								</td>
								<td>
									<input
										type="text"
										placeholder="Enter override (host:port)"
										class={tableField}
										bind:value={override}
									/>
								</td>
								<td>
									<button
										type="button"
										class="btn btn-sm w-full {primary}"
										disabled={targetHost === "" ||
											override === "" ||
											(targetHost in $waypoints && selected !== targetHost)}
										on:click={saveWaypoint}
										>{selected === targetHost && targetHost !== ""
											? "Update Waypoint"
											: "Add Waypoint"}</button
									>
								</td>
							</tr>
						</tfoot>
					</table>
				</div>
			{:else if section === "scope"}
				<GlobalScopeSection />
			{:else if section === "content-types"}
				<h3 id="settingsSourcesTitle" class="text-sm font-bold">Sources</h3>
				<p class="mb-2 text-xs opacity-70">
					The Ledger shows the ticked sources in every project that follows the app default.
				</p>
				<div id="settingsDefaultSources" class="mb-6" role="group" aria-labelledby="settingsSourcesTitle">
					{#each SOURCES as { id, label } (id)}
						<label
							data-source={id}
							class="flex w-fit cursor-pointer items-center gap-2 py-1 pr-3 text-sm"
						>
							<input
								type="checkbox"
								class="checkbox"
								checked={$defaultSources ? !$defaultSources.includes(id) : false}
								disabled={!$defaultSources}
								on:change={() => toggleDefaultSource(id)}
							/>
							{label}
						</label>
					{/each}
				</div>
				<div class="settings-sticky sticky -top-4 z-10 -mt-4 bg-surface-50-900-token pb-3 pt-4">
					<h3 class="text-sm font-bold">Content Types</h3>
					<p class="mb-3 text-xs opacity-70">
						The Ledger hides these types in every project that follows the app default. A project
						whose list is edited in the Ledger's Hidden menu keeps its own until it is reset.
					</p>
					<div class="flex items-stretch gap-2">
						<div class="input-group input-group-divider h-8 flex-1 grid-cols-[auto_minmax(0,1fr)]">
							<div class="input-group-shim"><Search size={15} /></div>
							<input
								id="settingsNewContentType"
								type="text"
								placeholder="Filter, or add a type (text/css or image/*)"
								class="h-full py-0 font-mono text-sm"
								spellcheck="false"
								autocomplete="off"
								bind:value={contentTypeFind}
								on:keydown={(e) => {
									if (e.key === "Enter") addDefaultContentType();
									if (e.key === "Escape") contentTypeFind = "";
								}}
							/>
						</div>
						<button
							type="button"
							class="btn btn-sm shrink-0 {primary}"
							disabled={!contentTypeList.addable}
							on:click={addDefaultContentType}
							>{contentTypeList.addable ? `Add ${contentTypeList.addable}` : "Add"}</button
						>
					</div>
					<p class="mt-1.5 text-xs opacity-60" id="settingsContentTypeCount">
						{#if contentTypeList.exists}
							Already hidden.
						{:else if contentTypeFind.trim()}
							{contentTypeList.shown} of {$defaultExclusion.length} match.{contentTypeList.addable
								? ` Enter adds ${contentTypeList.addable}.`
								: ""}
						{:else}
							{$defaultExclusion.length} types hidden.
						{/if}
					</p>
				</div>
				<div id="settingsDefaultContentTypes" class="columns-[18rem] gap-x-8">
					{#each contentTypeList.groups as group (group.label)}
						<section data-group={group.label} class="mb-4 break-inside-avoid">
							<h4 class="mb-1 text-xs font-semibold uppercase tracking-wide opacity-60">
								{group.label} <span class="font-normal">{group.types.length}</span>
							</h4>
							<ul>
								{#each group.types as type (type)}
									<li
										data-type={type}
										class="group flex items-center justify-between gap-2 border-b border-surface-300/60 py-1 pl-1 dark:border-surface-600/60"
									>
										<span class="truncate font-mono text-sm" title={type}>{type}</span>
										<button
											type="button"
											class="p-0.5 opacity-40 hover:bg-surface-300 hover:opacity-100 group-hover:opacity-80 dark:hover:bg-surface-600"
											title="Remove {type}"
											aria-label="Remove {type}"
											on:click={() =>
												saveDefaultExclusion($defaultExclusion.filter((t) => t !== type))}
											><X size={14} /></button
										>
									</li>
								{/each}
							</ul>
						</section>
					{:else}
						{#if !contentTypeFind.trim()}<p class="text-xs opacity-60">The Ledger hides no types.</p>{/if}
					{/each}
				</div>
			{:else if section === "protobuf"}
				<ProtoSchemasSection
					bind:this={sectionNav}
					bind:open={protoSchemaOpen}
					bind:adding={protoSchemaAdding}
					bind:backTo={sectionBackTo}
				/>
			{:else if section === "browser"}
				<h3 class="text-sm font-bold">Browser</h3>
				<p class="mb-4 text-xs opacity-70">Chrome that Marasi starts with the proxy configured.</p>
				<div class="table-container mb-4">
					<table class="table table-dense">
						<thead>
							<tr>
								<th>Chrome Path</th>
								<th class="w-44">OS</th>
								<th class="w-44"></th>
							</tr>
						</thead>
						<tbody>
							{#each chromePaths as path}
								<tr class="[&>td]:!align-middle">
									<td class="font-mono">{path.Path}</td>
									<td>{path.OS}</td>
									<td class="text-center">
										<button
											type="button"
											class={iconButton}
											title="Delete"
											on:click={() => deleteChromePath(path)}><X size={15} /></button
										>
									</td>
								</tr>
							{/each}
						</tbody>
						<tfoot>
							<tr>
								<td>
									<input
										type="text"
										placeholder="Enter Chrome Path (e.g. /usr/bin/google-chrome)"
										class={tableField}
										bind:value={selectedPath}
									/>
								</td>
								<td>
									<select class={tableField} bind:value={selectedOS}>
										<option value="">Select OS</option>
										<option value="windows">windows</option>
										<option value="darwin">darwin</option>
										<option value="linux">linux</option>
									</select>
								</td>
								<td>
									<button
										type="button"
										class="btn btn-sm w-full {primary}"
										disabled={selectedOS === "" || selectedPath === ""}
										on:click={addChromePath}>Add Path</button
									>
								</td>
							</tr>
						</tfoot>
					</table>
				</div>
				<div class="table-container">
					<table class="table table-dense">
						<thead>
							<tr>
								<th>Chrome Profile</th>
								<th class="w-44"></th>
							</tr>
						</thead>
						<tbody>
							{#each chromeProfiles as profile}
								<tr class="[&>td]:!align-middle">
									<td>{profile}</td>
									<td class="text-center">
										<button
											type="button"
											class={iconButton}
											title="Delete"
											on:click={() => deleteChromeProfile(profile)}><X size={15} /></button
										>
									</td>
								</tr>
							{/each}
						</tbody>
						<tfoot>
							<tr>
								<td>
									<input
										type="text"
										placeholder="Enter profile name"
										class={tableField}
										bind:value={selectedProfile}
									/>
								</td>
								<td>
									<button
										type="button"
										class="btn btn-sm w-full {primary}"
										disabled={selectedProfile === ""}
										on:click={addChromeProfile}>Add Profile</button
									>
								</td>
							</tr>
						</tfoot>
					</table>
				</div>
			{:else if section === "upstream"}
				<h3 class="text-sm font-bold">Upstream Proxy</h3>
				<p class="mb-4 text-xs opacity-70">Send a project's traffic through another proxy.</p>
				<div class={row}>
					<p>This project</p>
					<div class={control}>
						<!-- Redrawn when the options change: a select keeps the value it
						     falls back to when its option goes, even though the
						     selection did not change. -->
						{#key upstreamOptionsKey}
						<select
							class="select h-8 w-full py-1 text-sm"
							aria-label="This project's upstream proxy"
							title="Requests the proxy can't carry fail; they never go direct"
							value={$upstreamProxyStore.selected}
							on:change={(event) => useUpstreamProxy(event.currentTarget.value)}
						>
							<option value="">Direct</option>
							{#each $upstreamProxyStore.items as item}
								<option value={item.name}>{item.name}</option>
							{/each}
							{#if !$upstreamProxyStore.configured}
								<option value={$upstreamProxyStore.selected} disabled
									>{$upstreamProxyStore.selected} (not set up)</option
								>
							{/if}
						</select>
						{/key}
					</div>
				</div>
				{#if upstreamWarning}
					<p class="mt-2 text-xs text-error-500" role="alert" data-testid="upstream-warning">{upstreamWarning}</p>
				{/if}
				<div class={row}>
					<p>Test target</p>
					<div class={control}>
						<input type="text" class="input h-8 w-full py-1 font-mono text-sm" aria-label="Test target" bind:value={checkTarget} />
					</div>
				</div>
				<div class="table-container mt-4">
					<table class="table table-dense">
						<thead>
							<tr>
								<th class="w-40">Name</th>
								<th>Address</th>
								<th>Last test</th>
								<th class="w-28">CA</th>
								<th class="w-44"></th>
							</tr>
						</thead>
						<tbody>
							{#each $upstreamProxyStore.items as item (item.name)}
								{@const result = $upstreamProxyStore.checks[item.name]}
								<tr class="[&>td]:!align-middle">
									<td>{item.name}</td>
									<td class="font-mono">
										{#if upstreamAddress(item)}
											{upstreamAddress(item)}{#if item.has_credentials}<span class="ml-2 opacity-60"
													>with credentials</span
												>{/if}
										{:else}
											<span class="text-error-500">URL doesn't parse</span>
										{/if}
									</td>
									<td
										class={result?.outcome === "ok" ? "text-success-700 dark:text-success-400" : "text-error-500"}
										title={result?.message ?? ""}
									>
										{#if $upstreamProxyStore.checking === item.name}
											<span class="text-surface-900-50-token opacity-70">Testing…</span>
										{:else if result}
											{result.outcome === "ok" ? "Connected" : result.message}
										{/if}
									</td>
									<td>{item.has_ca ? "Yes" : ""}</td>
									<td>
										<div class="flex items-center justify-end gap-1">
											<button
												type="button"
												class="btn btn-sm h-8 {primary}"
												disabled={$upstreamProxyStore.checking !== "" || checkTarget.trim() === ""}
												on:click={() => upstreamProxyStore.check(item.name, checkTarget.trim())}>Test</button
											>
											<button
												type="button"
												class={iconButton}
												title="Edit"
												on:click={() => editUpstreamProxy(item)}><Pencil size={15} /></button
											>
											<button
												type="button"
												class={iconButton}
												title="Delete"
												on:click={() => removeUpstreamProxy(item.name)}><X size={15} /></button
											>
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
						<tfoot>
							<tr>
								<td>
									<input
										type="text"
										placeholder="Name"
										class={tableField}
										bind:value={upstreamName}
									/>
								</td>
								<td colspan="2">
									<input
										type="text"
										placeholder="http://, https:// or socks5://[user:pass@]host:port"
										class="{tableField} font-mono"
										bind:value={upstreamURL}
									/>
								</td>
								<td>
									<button
										type="button"
										class="btn btn-sm w-full {primary}"
										title={upstreamCA ? "Change the CA" : "Add a CA certificate"}
										on:click={chooseUpstreamCA}>{upstreamCA ? "CA Added" : "Add CA"}</button
									>
								</td>
								<td>
									<button
										type="button"
										class="btn btn-sm w-full {primary}"
										disabled={upstreamName.trim() === "" || upstreamURL.trim() === ""}
										on:click={addUpstreamProxy}>Add Upstream Proxy</button
									>
								</td>
							</tr>
						</tfoot>
					</table>
				</div>
			{:else if section === "highlights"}
				<div class="flex items-baseline justify-between gap-4">
					<h3 class="text-sm font-bold">Highlights</h3>
					<button
						type="button"
						class="btn btn-sm variant-soft"
						on:click={confirmResetHighlights}>Reset to defaults</button
					>
				</div>
				<p class="text-xs opacity-70">
					Colours apply to every project. An empty label shows the colour's name. A
					project can set its own label from the Ledger.
				</p>
				{#each $highlightPalette as highlight (highlight.number)}
					<div class={row} data-highlight={highlight.number}>
						<div class="flex items-center gap-3">
							<span
								class="h-4 w-4 shrink-0"
								style="background-color: {highlight.color}"
							></span>
							<div>
								<p>Highlight {highlight.number}</p>
								<p class="text-xs opacity-70">{highlight.appLabel ?? highlight.name}</p>
							</div>
						</div>
						<div class="{control} items-center gap-2">
							<input
								type="color"
								class="h-8 w-12 shrink-0 cursor-pointer border-0 bg-transparent p-0"
								aria-label="Highlight {highlight.number} colour"
								value={highlight.color}
								on:change={(event) =>
									saveHighlight(highlight.number, { color: event.currentTarget.value })}
							/>
							<input
								class="input h-8 w-full py-1 text-sm"
								type="text"
								aria-label="Highlight {highlight.number} label"
								placeholder={highlight.name}
								value={highlight.appLabel ?? ""}
								on:change={(event) =>
									saveHighlight(highlight.number, { label: event.currentTarget.value })}
							/>
						</div>
					</div>
				{/each}
			{:else if section === "extensions"}
				<h3 class="text-sm font-bold">Rigging</h3>
				{#if $platform === "ios"}
					<div class={row}>
						<div>
							<p>Rig interfaces</p>
							<p class="text-xs opacity-70">Let rigs open pages of their own</p>
						</div>
						<div class="{control} justify-end">
							<!-- Not bound: interfaces run only once it is saved. -->
							<SlideToggle
								name="extension-interfaces"
								label="Rig interfaces"
								active="bg-primary-500"
								checked={$marasiConfig.IOSExtensionInterfaces}
								on:change={(event) => setFlag("ios_extension_interfaces", String(event.target.checked))}
							/>
						</div>
					</div>
				{/if}
				{#if !$mobile}
					<RigSkillSection />
				{/if}
				<RigTrustSection spaced={$platform === "ios" || !$mobile} />
			{:else if section === "limits"}
				<MachineLimitsSection />
			{:else if section === "maintenance"}
				<h3 class="text-sm font-bold">Maintenance</h3>
				<p class="mb-4 text-xs opacity-70">
					Marasi keeps the open project's search index and sitemap up to date in the background.
					After an upgrade it may still be catching up on older pairs.
				</p>
				<div class={row} id="settingsRebuildIndex">
					<div>
						<p>Search index</p>
						<p class="text-xs opacity-70">
							Rebuild when text matches look wrong. This also makes older compressed bodies
							searchable.
						</p>
					</div>
					<div class={control}>
						<button
							type="button"
							class="btn btn-sm w-full variant-soft"
							disabled={$jobsStore.rebuilding != null || groupBuilding($jobsStore, "index")}
							on:click={() => confirmRebuild("index")}
							>{groupBuilding($jobsStore, "index") ? "Building…" : "Rebuild"}</button
						>
					</div>
				</div>
				<div class={row} id="settingsRebuildSitemap">
					<div>
						<p>Sitemap</p>
						<p class="text-xs opacity-70">Rebuild when sitemap counts look wrong.</p>
					</div>
					<div class={control}>
						<button
							type="button"
							class="btn btn-sm w-full variant-soft"
							disabled={$jobsStore.rebuilding != null || groupBuilding($jobsStore, "sitemap")}
							on:click={() => confirmRebuild("sitemap")}
							>{groupBuilding($jobsStore, "sitemap") ? "Building…" : "Rebuild"}</button
						>
					</div>
				</div>
				<h4 class="mt-4 mb-2 text-sm font-bold">Background jobs</h4>
				{#if $jobsStore.error}
					<p class="mb-2 text-xs text-error-500" role="alert">{$jobsStore.error}</p>
				{/if}
				<div class="table-container">
					<table class="table table-dense" id="settingsJobs">
						<thead>
							<tr>
								<th class="w-[60%]">Job</th>
								<th class="w-[40%]">State</th>
							</tr>
						</thead>
						<tbody>
							{#each $jobsStore.jobs as job (job.Name)}
								<tr data-job={job.Name}>
									<td>{jobLabel(job.Name)}</td>
									<td
										class={job.Complete
											? "opacity-70"
											: "text-warning-800 dark:text-warning-400"}>{jobStatus(job)}</td
									>
								</tr>
							{:else}
								<tr><td colspan="2" class="opacity-70">{$jobsStore.loaded ? "No jobs" : "Loading…"}</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			{:else if section === "updates"}
				<h3 class="text-sm font-bold">Updates</h3>
				<p class="text-xs opacity-70" data-testid="updates-app">Marasi App</p>
				{#if updateSettings?.Channel}
					<div class={row}>
						<p>Channel</p>
						<div class="{control} text-sm" role="radiogroup" aria-label="Channel">
							{#each channels as [value, label]}
								<button
									type="button"
									role="radio"
									aria-checked={updateSettings.Channel === value}
									disabled={switchingChannel}
									class="flex-1 px-3 py-1 {updateSettings.Channel === value
										? primary
										: 'bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600'}"
									on:click={() => chooseChannel(value)}>{label}</button
								>
							{/each}
						</div>
					</div>
				{/if}
				<div class={row}>
					<div>
						<p>{updateStatusLine($updateState)}</p>
						<p class="text-xs opacity-60 font-mono">{buildInfo?.Version ?? "…"}</p>
					</div>
					<div class="{control} justify-end gap-2">
						{#if showsUpdateIndicator($updateState)}
							<button
								type="button"
								class="btn btn-sm {primary}"
								on:click={() => modalStore.trigger(updatePanelModal())}>View</button
							>
						{/if}
						<button type="button" class="btn btn-sm {neutral}" disabled={checking} on:click={checkNow}
							><RefreshCw size={14} class={checking ? "animate-spin" : ""} /><span>Check</span></button
						>
					</div>
				</div>
				<div class={row}>
					<p>Check automatically</p>
					<div class="{control} justify-end">
						<SlideToggle
							name="update-checks"
							label="Check automatically"
							active="bg-primary-500"
							disabled={!updateSettings?.Channel}
							bind:checked={automaticChecks}
							on:change={() => setAutomaticChecks(automaticChecks)}
						/>
					</div>
				</div>
				{#if updateSettings?.Channel}
					<div class={row}>
						<p>Latest release</p>
						<div class="{control} justify-end">
							<button
								type="button"
								class="btn btn-sm {primary}"
								disabled={reinstalling}
								on:click={reinstall}>{reinstalling ? "Reinstalling…" : "Reinstall"}</button
							>
						</div>
					</div>
				{/if}
			{:else}
				<h3 class="text-sm font-bold">About</h3>
				<div class={row}>
					<p>Version</p>
					<p class="{control} font-mono text-sm">{buildInfo?.Version ?? "…"}</p>
				</div>
				<div class={row}>
					<p>Build channel</p>
					<p class="{control} font-mono text-sm">{buildInfo?.Channel ?? "…"}</p>
				</div>
				<div class={row}>
					<div>
						<p>Open-source licences</p>
						<p class="text-xs opacity-70">Libraries Marasi includes</p>
					</div>
					<div class={control}>
						<button
							type="button"
							class="btn btn-sm w-full {primary}"
							data-testid="view-licences"
							on:click={() => modalStore.trigger({ type: "component", component: "Licences" })}>View</button
						>
					</div>
				</div>
			{/if}
		</section>
	</div>
</div>

<style>
	/* Hidden but on a narrow mobile screen (below). */
	:global(.settings-chevron),
	:global(.settings-back),
	:global(.settings-nav-header) {
		display: none;
	}
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	@media (max-width: 40rem) {
		/* Settings: the sections list or one section, full width (the
		   page's listing flag), and the rows stacked. */
		:global(html.mobile .settings-page) {
			padding: 0.75rem;
		}
		/* The list and the section sit side by side on a track, edge to
		   edge, which slides between them (--pane-index) and follows the
		   finger while it drags (--swipe-dx, swipePanes), as iOS Settings
		   does. The title rides with the list. */
		:global(html.mobile .settings-page > .settings-header) {
			display: none;
		}
		:global(html.mobile .settings-nav-header) {
			display: flex;
		}
		:global(html.mobile .settings-body) {
			margin: 0 -0.75rem -0.75rem;
			overflow: hidden;
			border-top-width: 0;
			touch-action: pan-y;
		}
		:global(html.mobile .settings-nav),
		:global(html.mobile .settings-section) {
			flex: 0 0 100%;
			transform: translate3d(calc(var(--pane-index, 0) * -100% + var(--swipe-dx, 0px)), 0, 0);
			transition: transform 300ms cubic-bezier(0.22, 1, 0.36, 1);
			overscroll-behavior: contain;
		}
		:global(html.mobile .settings-body[data-swiping] > *) {
			transition: none;
			will-change: transform;
		}
		:global(html.mobile .settings-nav) {
			width: auto;
			border-right-width: 0;
			padding: 0 0.75rem 0.75rem;
		}
		:global(html.mobile .settings-nav > button) {
			border-left-width: 0;
			background: transparent;
			padding-top: 0.625rem;
			padding-bottom: 0.625rem;
		}
		:global(html.mobile .settings-chevron) {
			display: block;
		}
		/* Back stays at the top of a scrolled section, above its sticky
		   head (.settings-sticky), and covers the section's top padding so
		   no scrolled row shows above it. */
		:global(html.mobile .settings-back) {
			display: flex;
			position: sticky;
			top: -0.75rem;
			z-index: 20;
			width: 100%;
			height: 2.5rem;
			margin: -0.75rem 0 0;
			padding-top: 0.75rem;
			padding-bottom: 0.5rem;
			background: rgb(var(--color-surface-50));
		}
		:global(html.mobile.dark .settings-back) {
			background: rgb(var(--color-surface-900));
		}
		:global(html.mobile .settings-section) {
			padding: 0.75rem;
		}
		/* A sticky head sits below the Back link: the desktop's pull up
		   into the section's 1rem top padding would cover it. */
		:global(html.mobile .settings-sticky) {
			top: 1.75rem;
			margin-top: 0;
			padding-top: 0;
		}
		/* A settings table stacks: its head hides, each row is a card whose
		   values wrap, and the add row is a form, one full-width field to a
		   line, its placeholders naming the fields. */
		:global(html.mobile .settings-section table),
		:global(html.mobile .settings-section table > tbody),
		:global(html.mobile .settings-section table > tfoot) {
			display: block;
			width: 100%;
		}
		:global(html.mobile .settings-section table > thead) {
			display: none;
		}
		:global(html.mobile .settings-section table > tbody > tr) {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			column-gap: 0.75rem;
			row-gap: 0.25rem;
			padding: 0.5rem 0.75rem;
			border-bottom: 1px solid rgb(var(--color-surface-500) / 0.2);
		}
		:global(html.mobile .settings-section table > tbody > tr > td) {
			display: block;
			padding: 0 !important;
			border: 0;
			overflow-wrap: anywhere;
		}
		:global(html.mobile .settings-section table > tbody > tr > td:last-child) {
			margin-left: auto;
		}
		:global(html.mobile .settings-section table > tfoot > tr) {
			display: flex;
			flex-direction: column;
			gap: 0.5rem;
			padding: 0.75rem;
		}
		:global(html.mobile .settings-section table > tfoot > tr > td) {
			display: block;
			width: 100%;
			padding: 0 !important;
		}
		:global(html.mobile .settings-section table > tfoot > tr > td:empty) {
			display: none;
		}
		:global(html.mobile .settings-section table > tfoot input),
		:global(html.mobile .settings-section table > tfoot select) {
			width: 100%;
		}
	}
</style>
