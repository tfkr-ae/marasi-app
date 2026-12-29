<script>
	// CyberChef, built from its pinned tag and served from the app's origin
	// (frontend/cyberchef/build.js), in a frame the app fully controls: its
	// keys go through Marasi's dispatcher, it takes the app's palette and Text
	// size, it shows the open recipe, and its Save and Load recipe buttons
	// open Rename and Switch. chefAdapter is the only code that reaches into
	// CyberChef itself. It keeps the shown recipe's input sources (send.js)
	// by tab, and tells the page the open tab's source (`open`).
	import { createEventDispatcher, onDestroy, tick } from "svelte";
	import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { chefAdapter } from "./chefAdapter.js";
	import { chefColumns, chefTheme } from "./chefTheme.js";
	import { sourcesByTab, sourcesOfTabs } from "./send.js";
	import { forwardMenuShortcuts } from "../../keybindings/app.js";
	import { textScale } from "../../../stores/textSizeStore.js";
	import { mobileCheck } from "../../platform.js";
	import { installMenuSwipe } from "../../menuSwipe.js";

	/** The open recipe ({ id, clientKey?, loaded?, operations, inputs, sources? }). */
	export let recipe;
	/** Whether the CyberChef page is currently visible; pauses background polling when hidden. */
	export let active = true;
	/** Optional lazy body loader for unloaded persisted recipes: (id) → Promise<recipe>. */
	export let ensureLoaded = null;

	const dispatch = createEventDispatcher();
	// Skeleton's modal store, which the tool harness doesn't set up.
	let modalStore = null;
	try {
		modalStore = getModalStore();
	} catch {
		// No modals to keep the menu from opening over.
	}
	// What CyberChef holds is recorded this often, and before a switch.
	const SNAPSHOT_MS = 500;

	let frame;
	let adapter = null;
	let shownId = null;
	let shownKey = null;
	let shownRemoteVersion = 0;
	let loading = Promise.resolve();
	let loadingRecipe = false;
	let pendingReported = false;
	let activitySeq = 0;
	let stopKeys = () => {};
	let stopSwipe = () => {};
	let stopState = () => {};
	let resizes;
	let poll;
	// The shown recipe's input sources, by input tab number.
	let byTab = new Map();
	let openKey = "";

	function setPending(next) {
		if (pendingReported === next) return;
		pendingReported = next;
		dispatch("pending", next);
	}

	function applyTheme(dark, scale) {
		const doc = frame?.contentDocument;
		if (!adapter || !doc) return;
		const body = getComputedStyle(document.body);
		const theme = chefTheme((name) => body.getPropertyValue(name), { dark, scale });
		adapter.setTheme(theme.themeClass);
		let style = doc.getElementById("marasi-theme");
		if (!style) {
			style = doc.createElement("style");
			style.id = "marasi-theme";
			doc.head.appendChild(style);
		}
		style.textContent = theme.css;
		fitColumns(scale);
	}

	// CyberChef's columns, refit when the frame's width or the Text size
	// changes, so the Recipe column keeps its share on a narrow frame.
	let fitted = "";
	function fitColumns(scale = $textScale) {
		const width = frame?.clientWidth;
		if (!adapter || !width) return;
		const key = `${width}:${scale}`;
		if (key === fitted) return;
		fitted = key;
		try {
			adapter.setColumns(chefColumns(width, scale));
		} catch {
			// The frame is going away.
		}
	}

	// Records what CyberChef holds for the recipe it shows, when that changed.
	// Guarded on `shownKey` (stable across local-to-UUID promotion) rather than
	// `shownId`, so an in-flight snapshot or flush is never dropped when a blank
	// recipe promotes to a server UUID.
	let recorded = "";
	async function snapshot() {
		const key = shownKey;
		if (!adapter || !key) return;
		const seq = activitySeq;
		try {
			const operations = adapter.getRecipe();
			const tabs = await adapter.getInputTabs();
			if (key !== shownKey) return;
			const id = shownId;
			if (!id) return;
			// A removed tab's source goes with it.
			const nums = tabs.map((tab) => tab.num);
			for (const num of byTab.keys()) if (!nums.includes(num)) byTab.delete(num);
			tellOpen();
			const now = held(operations, tabs);
			if (now.key !== recorded) {
				recorded = now.key;
				dispatch("change", { id, ...now.recipe });
			}
			if (seq === activitySeq) setPending(false);
		} catch {
			// The frame is going away.
		}
	}

	// The recipe CyberChef holds in input tabs `tabs`, with their sources,
	// and the key it is recorded under.
	function held(operations, tabs) {
		const recipe = {
			operations,
			inputs: tabs.map((tab) => tab.text),
			sources: sourcesOfTabs(tabs.map((tab) => tab.num), byTab),
		};
		return { recipe, key: JSON.stringify(recipe) };
	}

	// Tells the page the open input tab and its source when either changed.
	function tellOpen() {
		const num = adapter.openTab();
		const source = byTab.get(num) ?? null;
		const key = JSON.stringify([shownId, num, source]);
		if (key === openKey) return;
		openKey = key;
		dispatch("open", { num, source });
	}

	async function reloadInPlace(next) {
		if (!adapter || !next) return;
		const prevId = shownId;
		const prevKey = shownKey;
		loadingRecipe = true;
		setPending(false);
		dispatch("loading", true);
		try {
			let target = next;
			if (target.loaded === false && ensureLoaded) {
				if (target.loadError) return;
				const loaded = await ensureLoaded(target.id);
				if (!loaded) return;
				target = loaded;
			}
			const prevTabs = await adapter.getInputTabs();
			const activeNum = adapter.openTab();
			const activeIndex = prevTabs.findIndex((tab) => tab.num === activeNum);
			const openIndex = activeIndex >= 0 ? activeIndex : null;

			// Pause background snapshot polling while CyberChef clears and reloads tabs.
			shownId = null;
			shownKey = null;
			await adapter.load(target, { openIndex });
			const tabs = await adapter.getInputTabs();
			byTab = sourcesByTab(tabs.map((tab) => tab.num), target.sources);
			shownId = target.id;
			shownKey = target.clientKey ?? target.id;
			shownRemoteVersion = target.remoteVersion ?? 0;
			recorded = held(adapter.getRecipe(), tabs).key;
			setPending(false);
			tellOpen();
		} catch (err) {
			if (shownId === null) shownId = prevId;
			if (shownKey === null) shownKey = prevKey;
			dispatch("error", { error: err, kind: "recipe" });
		} finally {
			loadingRecipe = false;
			dispatch("loading", false);
		}
	}

	async function show(next) {
		if (!adapter || !next) return;
		const nextKey = next.clientKey ?? next.id;
		const nextRemoteVersion = next.remoteVersion ?? 0;
		if (nextKey === shownKey) {
			// Local blank recipe promoted to a server UUID: keep CyberChef in place.
			shownId = next.id;
			if (nextRemoteVersion !== shownRemoteVersion) {
				await reloadInPlace(next);
			}
			return;
		}
		if (next.loaded === false && next.loadError) return;
		const prevId = shownId;
		await snapshot();
		if (prevId) dispatch("leave", { id: prevId });
		shownId = null;
		shownKey = null;
		shownRemoteVersion = 0;
		loadingRecipe = true;
		setPending(false);
		dispatch("loading", true);
		try {
			let target = next;
			if (target.loaded === false && ensureLoaded) {
				const loaded = await ensureLoaded(target.id);
				if (!loaded) return;
				target = loaded;
			}
			await adapter.load(target);
			const tabs = await adapter.getInputTabs();
			byTab = sourcesByTab(tabs.map((tab) => tab.num), target.sources);
			shownId = target.id;
			shownKey = target.clientKey ?? target.id;
			shownRemoteVersion = target.remoteVersion ?? 0;
			recorded = held(adapter.getRecipe(), tabs).key;
			setPending(false);
			tellOpen();
		} catch (err) {
			dispatch("error", { error: err, kind: "recipe" });
		} finally {
			loadingRecipe = false;
			dispatch("loading", false);
		}
	}

	// CyberChef's Save and Load recipe buttons, and its Load key (Ctrl+Alt+L),
	// are the app's Rename and Switch; its local storage never holds recipes.
	function interceptRecipeButtons(win, doc) {
		win.addEventListener(
			"keydown",
			(event) => {
				if (!(event.ctrlKey && event.altKey && event.code === "KeyL")) return;
				event.preventDefault();
				event.stopImmediatePropagation();
				dispatch("loadRecipe");
			},
			true,
		);
		doc.addEventListener(
			"click",
			(event) => {
				const button = event.target.closest?.("#save, #load");
				if (!button) return;
				event.preventDefault();
				event.stopImmediatePropagation();
				dispatch(button.id === "save" ? "saveRecipe" : "loadRecipe");
			},
			true,
		);
	}

	async function onLoad() {
		const win = frame.contentWindow;
		const next = chefAdapter(win);
		try {
			await next.ready();
		} catch (err) {
			dispatch("error", { error: err, kind: "boot" });
			return;
		}
		adapter = next;
		stopKeys();
		stopKeys = forwardMenuShortcuts(win);
		stopState();
		stopState = next.onStateChange(() => {
			if (loadingRecipe || !shownKey) return;
			activitySeq++;
			setPending(true);
		});
		interceptRecipeButtons(win, frame.contentDocument);
		// The frame's touches never reach the app's window, so the swipe
		// that opens the Marasi menu is installed in the frame as well. Not
		// awaited: the recipe must load before anything else runs here.
		stopSwipe();
		mobileCheck.then((onMobile) => {
			if (onMobile && adapter === next) stopSwipe = installMenuSwipe(win, modalStore);
		});
		fitted = "";
		applyTheme(!$modeCurrent, $textScale);
		resizes?.disconnect();
		resizes = new ResizeObserver(() => fitColumns());
		resizes.observe(frame);
		loading = show(recipe);
		await loading;
		syncPoll(active);
		dispatch("ready", { adapter });
	}

	function syncPoll(isActive) {
		clearInterval(poll);
		poll = null;
		if (isActive && adapter) {
			poll = setInterval(snapshot, SNAPSHOT_MS);
		}
	}

	let wasActive = active;
	$: if (active !== wasActive) {
		wasActive = active;
		if (active) {
			syncPoll(true);
			requestAnimationFrame(() => fitColumns());
		} else {
			const leavingId = shownId;
			snapshot().then(() => {
				if (leavingId) dispatch("leave", { id: leavingId });
			});
			syncPoll(false);
		}
	}

	$: applyTheme(!$modeCurrent, $textScale);
	$: if (adapter && recipe && !recipe.loadError) loading = loading.then(() => show(recipe));

	/**
	 * Resolves once CyberChef shows the recipe it was last given, so text
	 * put in after it lands in that recipe, not one a load then replaces.
	 */
	export async function settled() {
		await tick();
		let current;
		do {
			current = loading;
			await current;
		} while (current !== loading);
	}

	/** Records what CyberChef holds now, before something reads the recipe. */
	export function flush() {
		return snapshot();
	}

	/** Sets (or, with null, clears) input tab `num`'s source, and records it. */
	export function setSource(num, source) {
		if (source) byTab.set(num, source);
		else byTab.delete(num);
		return snapshot();
	}

	onDestroy(() => {
		clearInterval(poll);
		setPending(false);
		stopKeys();
		stopSwipe();
		stopState();
		resizes?.disconnect();
	});
</script>

<iframe
	bind:this={frame}
	src="/tools/cyberchef/index.html"
	title="CyberChef"
	class="absolute inset-0 h-full w-full border-0"
	data-testid="cyberchef-frame"
	on:load={onLoad}
></iframe>
