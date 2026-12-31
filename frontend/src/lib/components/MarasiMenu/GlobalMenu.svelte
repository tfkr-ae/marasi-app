<script>
	// Global menu actions: mounted once by the layout, so they work on every
	// route regardless of which page mounted first. Registers a live handler
	// per catalog action with the central dispatcher, keeps the dispatcher's
	// catalog and platform current, publishes the global entries
	// that every Marasi menu lists (globalMenuEntries), and renders the global
	// Marasi menu used where a page has no menu of its own.
	import { goToRoute } from "../../navigation.js";
	import { onDestroy, onMount } from "svelte";
	import { get } from "svelte/store";
	import {
		getDrawerStore,
		getModalStore,
		getToastStore,
		modeCurrent,
	} from "@skeletonlabs/skeleton";
	import { ChromeIcon, ToolIcon, ZapIcon } from "svelte-feather-icons";
	import {
		AArrowDown,
		AArrowUp,
		ALargeSmall,
		AnchorIcon,
		ArrowUpCircle,
		Binoculars,
		BookIcon,
		BookOpenCheckIcon,
		CompassIcon,
		Copy,
		Download,
		EyeOff,
		FlagIcon,
		FolderOpen,
		FolderPlus,
		PartyPopper,
		Network,
		Power,
		SendIcon,
		Settings,
		Sparkles,
		Swords,
		ChefHat,
		Hammer,
		Toolbox,
		CookingPot,
		Sun,
		ToggleLeft,
		Brush,
		Shapes,
		ScrollText,
		AppWindow,
	} from "lucide-svelte";
	import MarasiMenu from "./MarasiMenu.svelte";
	import { ToggleFlag } from "../../bindings/github.com/tfkr-ae/marasi-app/app.js";
	import { checkpointStore } from "../../../stores/checkpointStore";
	import { updatePanelModal } from "../../updates.js";
	import { connectionsModal, openInWindowModal } from "../../connection/modal.js";
	import { startChrome } from "../../chrome.js";
	import { chefShown, hiddenInMenu, mobile, windowsShown } from "../../platform.js";
	import { openNewWindow } from "../../connection/windows.js";
	import { checkForUpdatesAndShowResult } from "../../../stores/updateStore";
	import {
		interceptFlag,
		keybindingState,
		listenerActive,
		marasiConfig,
	} from "../../../stores.js";
	import {
		chromeError,
		copyCertificate,
		downloadCertificate,
		listenerModal,
		openExportProject,
		openNewProject,
		openProjectPicker,
		toggleListener,
	} from "../../globalActions.js";
	import {
		globalMenuEntries,
		menuDispatcher,
	} from "../../keybindings/app.js";
	import {
		DEFAULT_TEXT_SIZE,
		largerTextSize,
		smallerTextSize,
	} from "../../textSize.js";
	import { setTextSize, textSize } from "../../../stores/textSizeStore.js";
	import { setLightMode } from "../../lightMode.js";
	import {
		buildCatalog,
		interfaceActionId,
	} from "../../keybindings/catalog.js";
	import { OPEN_MENU } from "../../keybindings/keymap.js";
	import { page } from "$app/stores";
	import { addOpenPairToDrawing } from "../../tools/addToDrawing.js";
	import { platformFromDesktopOS } from "../../keybindings/platform.js";
	import { sendFocusedToChef, trackEditors } from "../../tools/cyberchef/sendAction.js";
	import { interactActivator } from "../../interact.js";
	import { railOrder } from "../../../stores/railOrderStore.js";
	import { toggleHiddenHeaders } from "../../../stores/hiddenHeadersStore.js";
	import { toastError, toastWarning } from "../../toasts.js";
	import { toggleServiceLog } from "../../serviceLog.js";
	import { actionsOn } from "../../extensions/actionItems.js";
	import { runExtensionAction } from "../../extensions/actions.js";
	import { shortName } from "../../extensions/extensionText.js";
	import { extensionActions } from "../../../stores/extensionActionsStore.js";
	import { extensionInterfaces } from "../../../stores/extensionInterfacesStore.js";
	import { interfaceIcon } from "../../extensions/interface/icons.js";
	import { interfacePath } from "../../extensions/interface/route.js";
	import { rigSkillModal } from "../../extensions/rigSkill.js";

	const drawerStore = getDrawerStore();
	const modalStore = getModalStore();
	const toastStore = getToastStore();

	function closeAndGoto(url) {
		drawerStore.close();
		modalStore.close();
		document.querySelector("dialog[open]")?.close();
		goToRoute(url);
	}

	// Changes the Text size, or does nothing when it is already that size,
	// as at either end of the scale. The change itself is the feedback.
	function changeTextSize(step) {
		const current = get(textSize);
		const next = step(current);
		if (next !== current) setTextSize(next);
	}

	// Opens the modal, or closes it when it is already on top.
	function toggleModal(settings) {
		const top = get(modalStore)[0];
		if (!top) modalStore.trigger(settings);
		else if (top.component === settings.component) modalStore.close();
	}

	const handlers = {
		"global.go-home": () => closeAndGoto("/"),
		"global.go-ledger": () => closeAndGoto("/ledger"),
		"global.go-compass": () => closeAndGoto("/compass"),
		"global.go-checkpoint": () => closeAndGoto("/checkpoint"),
		"global.go-launchpad": () => closeAndGoto("/launchpad"),
		"global.go-armory": () => closeAndGoto("/armory"),
		"global.go-logbook": () => closeAndGoto("/logbook"),
		"global.go-extensions": () => closeAndGoto("/extensions"),
		"global.go-workshop": () => closeAndGoto("/workshop"),
		"global.go-cyberchef": () => closeAndGoto("/cyberchef"),
		"global.go-excalidraw": () => closeAndGoto("/excalidraw"),
		"global.go-interact": () =>
			interactActivator.activate(() => closeAndGoto("/interact")),
		"global.go-settings": () => closeAndGoto("/settings"),
		// The Ledger's open pair, on the last-opened drawing.
		"global.add-to-drawing": () => addOpenPairToDrawing(toastStore, get(page).url.pathname),
		// Without CyberChef (chefShown), its shortcut does nothing.
		"global.send-to-cyberchef": () => get(chefShown) && sendFocusedToChef(toastStore),
		"global.start-chrome": () =>
			startChrome().catch(chromeError(toastStore, "Error starting Chrome")),
		"global.download-certificate": () => downloadCertificate(toastStore),
		"global.copy-certificate": () => copyCertificate(toastStore),
		"global.jump-to-toast": () => {
			const action = get(toastStore).at(-1)?.action;
			drawerStore.close();
			modalStore.close();
			document.querySelector("dialog[open]")?.close();
			action?.response();
		},
		"global.open-project": () => {
			const top = get(modalStore)[0];
			if (!top) openProjectPicker(toastStore, modalStore);
			else if (top.toggleAction === "global.open-project") modalStore.close();
		},
		"global.new-project": () => {
			const top = get(modalStore)[0];
			if (!top) openNewProject(toastStore, modalStore);
			else if (top.toggleAction === "global.new-project") modalStore.close();
		},
		"global.export-project": () => {
			const top = get(modalStore)[0];
			if (!top) openExportProject(toastStore, modalStore);
			else if (top.toggleAction === "global.export-project") modalStore.close();
		},
		"global.setup-listener": () => toggleModal(listenerModal(toastStore)),
		"global.toggle-listener": () => toggleListener(toastStore),
		"global.toggle-vim": () =>
			ToggleFlag("vim_enabled").then((config) =>
				marasiConfig.set(config),
			),
		"global.toggle-hidden-headers": () =>
			toggleHiddenHeaders().catch((error) =>
				toastError(toastStore, "Failed to save hidden headers setting", error),
			),
		"global.toggle-light-mode": () => setLightMode(!get(modeCurrent)),
		"global.increase-text-size": () => changeTextSize(largerTextSize),
		"global.decrease-text-size": () => changeTextSize(smallerTextSize),
		"global.reset-text-size": () => changeTextSize(() => DEFAULT_TEXT_SIZE),
		"global.check-for-updates": checkForUpdates,
		"global.toggle-intercept": () => checkpointStore.toggleIntercept(),
		"global.connections": () => toggleModal(connectionsModal()),
		"global.new-window": () => openNewWindow(toastStore),
		"global.open-in-new-window": () => get(windowsShown) && toggleModal(openInWindowModal()),
		"global.open-service-log": () => {
			modalStore.close();
			// Docked on Home, the log is already there: bring it into view.
			if (toggleServiceLog(drawerStore, get(drawerStore)))
				document.querySelector('[data-testid="home-service-log-panel"]')?.scrollIntoView({ block: "nearest" });
		},
		"global.install-rig-skill": () => {
			if (get(mobile)) return;
			toggleModal(rigSkillModal());
		},
	};

	// "Check for updates…": an update opens the details panel; otherwise a
	// toast says why there is none.
	function checkForUpdates() {
		return checkForUpdatesAndShowResult(toastStore, () =>
			toggleModal(updatePanelModal()),
		);
	}

	const icons = {
		"global.go-home": AnchorIcon,
		"global.go-ledger": BookIcon,
		"global.go-compass": CompassIcon,
		"global.go-checkpoint": FlagIcon,
		"global.go-launchpad": SendIcon,
		"global.go-armory": Swords,
		"global.go-logbook": BookOpenCheckIcon,
		"global.go-extensions": Hammer,
		"global.go-workshop": Toolbox,
		"global.go-cyberchef": ChefHat,
		"global.go-excalidraw": Brush,
		"global.go-interact": ZapIcon,
		"global.go-settings": Settings,
		"global.add-to-drawing": Shapes,
		"global.send-to-cyberchef": CookingPot,
		"global.start-chrome": ChromeIcon,
		"global.download-certificate": Download,
		"global.copy-certificate": Copy,
		"global.jump-to-toast": PartyPopper,
		"global.open-project": FolderOpen,
		"global.new-project": FolderPlus,
		"global.export-project": Download,
		"global.setup-listener": Binoculars,
		"global.toggle-listener": Power,
		"global.toggle-vim": ToggleLeft,
		"global.toggle-hidden-headers": EyeOff,
		"global.toggle-light-mode": Sun,
		"global.increase-text-size": AArrowUp,
		"global.decrease-text-size": AArrowDown,
		"global.reset-text-size": ALargeSmall,
		"global.check-for-updates": ArrowUpCircle,
		"global.toggle-intercept": ToggleLeft,
		"global.connections": Network,
		"global.new-window": AppWindow,
		"global.open-in-new-window": AppWindow,
		"global.open-service-log": ScrollText,
		"global.install-rig-skill": Sparkles,
	};

	$: menuDispatcher.configure({
		platform: platformFromDesktopOS($marasiConfig.DesktopOS),
	});
	$: menuDispatcher.configure({ catalog: buildCatalog({ railOrder: $railOrder, interfaces: $extensionInterfaces }) });
	// Going to each extension's interface: its handler and its icon.
	let unregisterInterfaces = [];
	$: {
		unregisterInterfaces.forEach((unregister) => unregister());
		unregisterInterfaces = $extensionInterfaces.map(({ id, packageId }) =>
			menuDispatcher.register(interfaceActionId(packageId), () => closeAndGoto(interfacePath(id))),
		);
	}
	onDestroy(() => unregisterInterfaces.forEach((unregister) => unregister()));
	$: interfaceIcons = Object.fromEntries($extensionInterfaces.map(({ packageId, icon }) => [interfaceActionId(packageId), interfaceIcon(icon)]));
	// The saved profile: the dispatcher resolves its active variant for the
	// current platform, or keeps factory shortcuts and reports a problem.
	$: if ($keybindingState) {
		menuDispatcher.configure({ keybindings: $keybindingState });
	}
	let reportedKeybindingProblem = "";
	$: if (
		$menuDispatcher.problem &&
		$menuDispatcher.problem !== reportedKeybindingProblem
	) {
		reportedKeybindingProblem = $menuDispatcher.problem;
		toastWarning(toastStore, `Keybindings: ${reportedKeybindingProblem}`);
	}

	function entry(action, { intercept, listenerActive, interfaceIcons }) {
		let name = action.label;
		if (action.id === "global.toggle-intercept") {
			name = intercept ? "Toggle Intercept Off" : "Toggle Intercept On";
		} else if (action.id === "global.toggle-listener") {
			name = listenerActive ? "Stop Listener" : "Start Listener";
		}
		return {
			actionId: action.id,
			name,
			subtitle: action.description,
			keywords: action.keywords,
			icon: icons[action.id] ?? interfaceIcons[action.id],
		};
	}

	$: menuOptions = $menuDispatcher.catalog
		.inContext("global")
		.filter(
			(action) =>
				action.id !== OPEN_MENU &&
				!hiddenInMenu(action.id, {
					mobile: $mobile,
					chefShown: $chefShown,
					windows: $windowsShown,
				}),
		)
		.map((action) =>
			entry(action, {
				intercept: $interceptFlag,
				listenerActive: $listenerActive,
				interfaceIcons,
			}),
		);
	// The project actions the running rigs offer, after the app's own.
	$: extensionOptions = actionsOn($extensionActions, "project").map((chosen) => ({
		key: `${chosen.extension.id}:${chosen.action.id}`,
		name: `${shortName(chosen.extension.name)}: ${chosen.action.label}`,
		subtitle: "Rig action",
		keywords: `rig, extension, ${chosen.extension.name}`,
		icon: Hammer,
		run: () => runExtensionAction(chosen, null, { toastStore, modalStore }),
	}));
	$: globalMenuEntries.set([...menuOptions, ...extensionOptions]);

	onMount(() => {
		const unregister = Object.entries(handlers).map(([id, handler]) =>
			menuDispatcher.register(id, handler),
		);
		const stopTracking = trackEditors();
		return () => {
			stopTracking();
			unregister.forEach((fn) => fn());
		};
	});
</script>

<MarasiMenu paletteTier="global" />
