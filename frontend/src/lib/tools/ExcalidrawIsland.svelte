<script>
	// Excalidraw (a React component) mounted in the Svelte page, with no
	// frame, so Marasi's window key listener sees every key and the canvas
	// follows the app's theme (docs/adr/2026-11-21-excalidraw-is-a-react-
	// island-and-cards-are-the-apps-own-markup.md). React and Excalidraw load
	// the first time the page opens. Its fonts come from the app's own
	// static assets (excalidrawAssets.js), and every feature that reaches the
	// network or the file system is off.
	import { onDestroy, onMount } from "svelte";

	/** The drawing to show: { id, clientKey?, scene, files }. Remount (key by clientKey) to switch. */
	export let drawing;
	export let dark = false;
	/** Local-only viewport ({ scrollX, scrollY, zoom }), never persisted to Marasi. */
	export let viewport = null;
	/**
	 * Called with the drawing's id and its persisted { scene, files } when
	 * elements, viewBackgroundColor, or files change (at most every 250 ms
	 * and on unmount). Viewport-only changes do not trigger onChange.
	 */
	export let onChange = (_id, _content) => {};
	/** Called when the local viewport (scrollX, scrollY, zoom) changes. */
	export let onViewport = (_id, _viewport) => {};
	/** Called on unmount after flushing any buffered edit, so persisted saves flush immediately. */
	export let onLeave = (_id) => {};
	/** Called when the 250 ms editor change buffer transitions between pending and flushed. */
	export let onPending = (_pending) => {};
	/** Called once Excalidraw is up, with its imperative API and the library module. */
	export let onReady = (_api, _lib) => {};
	/**
	 * Embeddables the app draws itself (cards): { accepts(link), mount(target,
	 * element) → { update(element), destroy() } }. Excalidraw's own embeds
	 * (YouTube and the like) stay off.
	 */
	export let embed = null;
	/** Called with a marasi:// link Excalidraw would open. */
	export let onOpenLink = (_link) => {};

	const currentDrawingId = () => drawing?.id;

	function contentKey(elements, viewBackgroundColor, files) {
		const els = (elements ?? []).map((el) =>
			el?.versionNonce != null ? `${el.id}:${el.version ?? 0}:${el.versionNonce}` : JSON.stringify(el),
		);
		const fileKeys = Object.keys(files ?? {}).sort();
		return JSON.stringify([els, viewBackgroundColor ?? null, fileKeys]);
	}

	let host;
	let root;
	let React;
	let lib;
	let api = null;
	let saveTimer;
	let pending = null;
	let pendingReported = false;
	let destroyed = false;

	function setPending(next) {
		if (pendingReported === next) return;
		pendingReported = next;
		onPending(next);
	}
	let failed = "";
	let EmbedView = null;
	let lastContentKey = contentKey(
		(drawing.scene?.elements ?? []).filter((el) => el && !el.isDeleted),
		drawing.scene?.appState?.viewBackgroundColor,
		drawing.files ?? {},
	);
	let lastViewportKey = "";

	// A React component that hosts one app-drawn embeddable in a div.
	function embedView() {
		return function AppEmbed({ element }) {
			const ref = React.useRef(null);
			const view = React.useRef(null);
			React.useEffect(() => {
				view.current = embed.mount(ref.current, element);
				return () => view.current?.destroy();
			}, [element.id]);
			React.useEffect(() => {
				view.current?.update(element);
			}, [element]);
			return React.createElement("div", { ref, style: { width: "100%", height: "100%" } });
		};
	}

	/** Opens Excalidraw's help dialog, its list of shortcuts. */
	export function openHelp() {
		api?.updateScene({ appState: { openDialog: { name: "help" } } });
	}

	/** Refreshes Excalidraw's cached canvas geometry after unhiding from display:none. */
	export function refresh() {
		api?.refresh?.();
	}

	/**
	 * Applies a remote update to the mounted canvas in place outside undo
	 * history, preserving the local viewport (scrollX, scrollY, zoom) and
	 * suppressing a re-emitted onChange for the remote content.
	 */
	export function applyRemoteScene(scene, files = {}) {
		if (!api || !lib) return;
		clearTimeout(saveTimer);
		pending = null;
		setPending(false);
		const nextFiles = files && typeof files === "object" ? files : {};
		const fileList = Object.values(nextFiles).filter((f) => f && f.id && f.dataURL);
		if (fileList.length) {
			api.addFiles(fileList);
		}
		const rawElements = Array.isArray(scene?.elements) ? scene.elements : [];
		const restored = lib.restoreElements(rawElements, null);
		const nextAppState = {};
		if (scene?.appState?.viewBackgroundColor !== undefined) {
			nextAppState.viewBackgroundColor = scene.appState.viewBackgroundColor;
		}
		const expectedBg =
			nextAppState.viewBackgroundColor !== undefined
				? nextAppState.viewBackgroundColor
				: api.getAppState?.()?.viewBackgroundColor;
		const addedFiles = Object.fromEntries(fileList.map((f) => [f.id, f]));
		const expectedFiles = { ...(api.getFiles?.() ?? {}), ...addedFiles };
		lastContentKey = contentKey(
			lib.getNonDeletedElements(restored),
			expectedBg,
			expectedFiles,
		);
		api.updateScene({
			elements: restored,
			...(Object.keys(nextAppState).length ? { appState: nextAppState } : {}),
			captureUpdate: lib.CaptureUpdateAction.NEVER,
		});
	}

	/**
	 * Merges any elements added to the stored drawing while the canvas was hidden
	 * (for example, Add to Drawing from the Ledger or Launchpad) without remounting.
	 */
	export function syncExternalElements(storedElements) {
		if (!api || !lib || !Array.isArray(storedElements) || !storedElements.length) return;
		const existing = api.getSceneElementsIncludingDeleted();
		const known = new Set(existing.map((el) => el.id));
		const added = storedElements.filter((el) => el && !known.has(el.id));
		if (!added.length) return;
		const restored = lib.restoreElements(added, null);
		const nextElements = [...existing, ...restored];
		api.updateScene({
			elements: nextElements,
			captureUpdate: lib.CaptureUpdateAction.NEVER,
		});
		lastContentKey = contentKey(
			lib.getNonDeletedElements(nextElements),
			api.getAppState()?.viewBackgroundColor,
			api.getFiles?.() ?? {},
		);
	}

	// The main menu without its network and file items (open, save, export,
	// collaboration, socials, Excalidraw+). The theme follows the app.
	function mainMenu() {
		const { MainMenu } = lib;
		const item = (Item) => React.createElement(Item, { key: Item.displayName ?? Item.name });
		return React.createElement(MainMenu, {}, [
			item(MainMenu.DefaultItems.SearchMenu),
			item(MainMenu.DefaultItems.Help),
			item(MainMenu.DefaultItems.ClearCanvas),
			React.createElement(MainMenu.Separator, { key: "separator" }),
			item(MainMenu.DefaultItems.ChangeCanvasBackground),
		]);
	}

	function render() {
		if (!root || !lib) return;
		root.render(
			React.createElement(lib.Excalidraw, {
				children: mainMenu(),
				theme: dark ? lib.THEME.DARK : lib.THEME.LIGHT,
				initialData: {
					elements: drawing.scene?.elements ?? [],
					appState: {
						...(drawing.scene?.appState ?? {}),
						...(viewport ?? {}),
						collaborators: new Map(),
					},
					files: drawing.files ?? {},
				},
				excalidrawAPI: (excalidrawApi) => {
					if (api === excalidrawApi) return;
					api = excalidrawApi;
					const settledAppState = api.getAppState?.() ?? {};
					lastContentKey = contentKey(
						lib.getNonDeletedElements(api.getSceneElements()),
						settledAppState.viewBackgroundColor,
						api.getFiles?.() ?? {},
					);
					onReady(api, lib);
				},
				validateEmbeddable: (link) => Boolean(embed?.accepts(link)),
				renderEmbeddable: (element) =>
					EmbedView && embed?.accepts(element.link)
						? React.createElement(EmbedView, { element, key: element.id })
						: null,
				aiEnabled: false,
				UIOptions: {
					canvasActions: {
						loadScene: false,
						saveToActiveFile: false,
						export: false,
						saveAsImage: false,
					},
				},
				// Links on shapes open nothing outside the app; a card's opens
				// its source in Marasi.
				onLinkOpen: (element, event) => {
					event.preventDefault();
					if (element.link?.startsWith("marasi://")) onOpenLink(element.link);
				},
				onChange: (elements, appState, files) => {
					pending = { elements, appState, files };
					if (lib) {
						const nextContentKey = contentKey(
							lib.getNonDeletedElements(elements),
							appState.viewBackgroundColor,
							files,
						);
						if (nextContentKey !== lastContentKey) setPending(true);
					}
					clearTimeout(saveTimer);
					saveTimer = setTimeout(flush, 250);
				},
			}),
		);
	}

	export function flush() {
		clearTimeout(saveTimer);
		if (!pending || !lib) {
			setPending(false);
			return;
		}
		const { elements, appState, files } = pending;
		pending = null;
		setPending(false);
		const id = currentDrawingId();
		const nextViewport = {
			scrollX: appState.scrollX,
			scrollY: appState.scrollY,
			zoom: appState.zoom,
		};
		const vpKey = JSON.stringify([nextViewport.scrollX, nextViewport.scrollY, nextViewport.zoom?.value]);
		if (vpKey !== lastViewportKey) {
			lastViewportKey = vpKey;
			onViewport(id, nextViewport);
		}
		const nonDeleted = lib.getNonDeletedElements(elements);
		const nextContentKey = contentKey(nonDeleted, appState.viewBackgroundColor, files);
		if (nextContentKey === lastContentKey) return;
		lastContentKey = nextContentKey;
		onChange(id, {
			scene: {
				elements: nonDeleted,
				appState: {
					viewBackgroundColor: appState.viewBackgroundColor,
				},
			},
			files: files ? { ...files } : {},
		});
	}

	onMount(async () => {
		window.EXCALIDRAW_ASSET_PATH = "/excalidraw-assets/";
		try {
			const [react, reactDom, excalidraw] = await Promise.all([
				import("react"),
				import("react-dom/client"),
				import("@excalidraw/excalidraw"),
				import("@excalidraw/excalidraw/index.css"),
			]);
			if (destroyed) return;
			React = react.default ?? react;
			lib = excalidraw;
			if (embed) EmbedView = embedView();
			root = (reactDom.default ?? reactDom).createRoot(host);
			render();
		} catch (err) {
			console.error("Loading Excalidraw failed:", err);
			failed = "Couldn't load Excalidraw";
		}
	});

	// The theme follows the app without remounting.
	$: dark, render();

	onDestroy(() => {
		destroyed = true;
		flush();
		onLeave(currentDrawingId());
		root?.unmount();
	});
</script>

<div bind:this={host} class="excalidraw-host" data-testid="excalidraw-canvas">
	{#if failed}<p class="p-4 text-xs">{failed}</p>{/if}
</div>

<style>
	.excalidraw-host {
		position: absolute;
		inset: 0;
	}
	/* No library: its browser opens Excalidraw's library site, and its menu
	   publishes there or loads and saves files. */
	.excalidraw-host :global(.default-sidebar-trigger),
	.excalidraw-host :global(.library-menu-browse-button),
	.excalidraw-host :global(.library-menu-dropdown-container) {
		display: none !important;
	}
</style>
