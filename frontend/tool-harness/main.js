// The tool contract checks' harness (scripts/check-tools.sh). It mounts the
// app's real Excalidraw island and CyberChef frame, built from the pinned
// versions, with the app's real keybinding dispatcher, and no Marasi service
// (servePairs answers a pair card's raw reads in its place).
// frontend/tool-checks/check-browser.js drives it from headless Chrome
// through window.harness.
//
// It is its own Vite app (tool-harness/vite.config.js), outside src/routes,
// so the app's build never contains it; check-release.js proves that on the
// release build.
import "../src/app.css";
import { modeCurrent } from "@skeletonlabs/skeleton";
import ExcalidrawIsland from "../src/lib/tools/ExcalidrawIsland.svelte";
import { createCardEmbed } from "../src/lib/tools/cardEmbed.js";
import { isCard, newCardElement } from "../src/lib/tools/cards.js";
import { cardSvg } from "../src/lib/tools/cardImage.js";
import { drawingFile } from "../src/lib/tools/drawingFile.js";
import { logbookStore } from "../src/stores/logbookStore.js";
import { service } from "../src/lib/service/index.js";
import ChefFrame from "../src/lib/tools/cyberchef/ChefFrame.svelte";
import { chefInbox, drainInbox } from "../src/lib/tools/cyberchef/send.js";
import { pairText } from "../src/lib/pairMessage.js";
import { installMenuShortcuts, menuDispatcher, menuPalettes, registerMenuActions } from "../src/lib/keybindings/app.js";
import { MACOS, WINDOWS_LINUX } from "../src/lib/keybindings/platform.js";

const params = new URLSearchParams(location.search);
menuDispatcher.configure({ platform: params.get("platform") === "macos" ? MACOS : WINDOWS_LINUX });

// What reached the app: menu toggles, actions and the frame's events.
const events = [];
const record = (name) => events.push(name);

// The dispatcher state the root layout would report on the tool's route.
let route = "/";
installMenuShortcuts(() => ({ route, modal: null, dialogOpen: false, capturing: false }));
// The page's Marasi menu: ⌘K toggles the most specific mounted one.
menuPalettes.register("page", { toggle: () => record("menu") });

const stage = document.getElementById("stage");
let teardown = () => {};

function reset(nextRoute) {
	teardown();
	teardown = () => {};
	stage.replaceChildren();
	events.length = 0;
	route = nextRoute;
}

const realFetch = globalThis.fetch.bind(globalThis);

let island = null;
let chef = null;
// The cards mode's Excalidraw: { api, lib }.
let up = null;
// The sync-check mode's Excalidraw state.
let syncState = null;

// The app's light or dark mode, as the layout sets it: Tailwind's dark
// class and Skeleton's modeCurrent (true in light).
function setMode(dark) {
	document.documentElement.classList.toggle("dark", dark);
	modeCurrent.set(!dark);
}

const until = async (check, message, ms = 15000) => {
	const start = Date.now();
	while (!check()) {
		if (Date.now() - start > ms) throw new Error(message);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
};

// The share of near-white pixels in an image (a data URL): a light card is
// mostly its light surface.
async function lightShare(dataURL) {
	const image = new Image();
	image.src = dataURL;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	const context = canvas.getContext("2d");
	context.drawImage(image, 0, 0);
	const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
	let light = 0;
	for (let i = 0; i < data.length; i += 4) if (data[i] > 225 && data[i + 1] > 225 && data[i + 2] > 225) light++;
	return light / (data.length / 4);
}

window.harness = {
	events: () => [...events],
	clearEvents: () => {
		events.length = 0;
	},

	/** Mounts the app's Excalidraw island with `skeletons` (convertToExcalidrawElements input). */
	async excalidraw(skeletons) {
		reset("/excalidraw");
		const mount = (elements) =>
			new ExcalidrawIsland({
				target: stage,
				props: { drawing: { id: "harness", scene: { elements }, files: {} }, dark: false },
			});
		// The island loads Excalidraw first, as on the app's page: Excalidraw
		// reads its asset path (the app's fonts) when its module loads.
		island = mount([]);
		await until(() => stage.querySelector(".excalidraw"), "Excalidraw didn't mount");
		const elements = (await import("@excalidraw/excalidraw")).convertToExcalidrawElements(skeletons);
		island.$destroy();
		island = mount(elements);
		// As the Excalidraw page registers it.
		const stop = registerMenuActions([
			{
				actionId: "excalidraw.shortcuts",
				handler: () => {
					record("excalidraw.shortcuts");
					island.openHelp();
				},
			},
		]);
		teardown = () => {
			stop();
			island.$destroy();
			island = null;
		};
	},

	setDark(dark) {
		setMode(dark);
		island?.$set({ dark });
	},

	/**
	 * Mounts the island with the app's cards (cardEmbed.js), as the
	 * Excalidraw page does, over the Logbook's `findings` (as the service's
	 * events deliver them). Resolves once Excalidraw is up.
	 */
	async cards({ findings = [] } = {}) {
		reset("/excalidraw");
		setMode(false);
		up = null;
		for (const finding of findings) logbookStore.applyRecord("finding", finding);
		const cards = createCardEmbed({ excalidraw: () => up, onOpen: () => record("open") });
		let stopChange = () => {};
		island = new ExcalidrawIsland({
			target: stage,
			props: {
				drawing: { id: "cards", scene: { elements: [] }, files: {} },
				dark: false,
				embed: cards.embed,
				onReady: (api, lib) => {
					up = { api, lib };
					stopChange = api.onChange((elements, appState) => cards.noteChange(elements, appState));
				},
			},
		});
		await until(() => up, "Excalidraw didn't come up");
		teardown = () => {
			stopChange();
			island.$destroy();
			island = null;
			up = null;
		};
	},

	/**
	 * Answers the service's raw reads of `pairs` ({ <id>: { Request, Response,
	 * StatusCode } }), as GET /traffic/<id> would, so a pair card reads its
	 * raw messages (pairRawStore.js) with no Marasi service.
	 */
	servePairs(pairs) {
		const base = "http://harness.invalid/";
		const encode = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
		globalThis.fetch = async (input, init) => {
			const url = String(input?.url ?? input);
			if (!url.startsWith(base)) return realFetch(input, init);
			const id = /\/traffic\/([^/?]+)/.exec(url)?.[1];
			const pair = id && pairs[decodeURIComponent(id)];
			if (!pair) return new Response(JSON.stringify({ code: "not_found" }), { status: 404, headers: { "content-type": "application/json" } });
			const body = {
				id,
				request: { raw: encode(pair.Request) },
				response: { raw: encode(pair.Response ?? ""), status_code: pair.StatusCode ?? 0 },
			};
			return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
		};
		service.use({ url: base });
	},

	/** Adds a card for `source` (a pair's with its row `last`) at scene point `at`, as Insert does; resolves to its id. */
	addCard(source, at, last = null) {
		const { api, lib } = up;
		const [element] = lib.restoreElements([newCardElement(source, at, { last })], null);
		api.updateScene({
			elements: [...api.getSceneElementsIncludingDeleted(), element],
			captureUpdate: lib.CaptureUpdateAction.IMMEDIATELY,
		});
		return element.id;
	},

	/** A finding changed elsewhere, as its service event applies it. */
	changeFinding(fields) {
		logbookStore.applyRecord("finding", fields);
	},

	/**
	 * Moves card `id` by (dx, dy) outside the undo history, as a content fit
	 * moves cards: Excalidraw updates no bound arrow for it.
	 */
	moveCard(id, dx, dy) {
		const { api, lib } = up;
		api.updateScene({
			elements: api
				.getSceneElementsIncludingDeleted()
				.map((element) => (element.id === id ? lib.newElementWith(element, { x: element.x + dx, y: element.y + dy }) : element)),
			captureUpdate: lib.CaptureUpdateAction.NEVER,
		});
	},

	/** The cards mode's scroll and zoom. */
	cardAppState() {
		const { scrollX, scrollY, zoom } = up.api.getAppState();
		return { scrollX, scrollY, zoom: zoom.value };
	},

	/** The cards mode's scene, as plain data. */
	cardScene() {
		return up.api.getSceneElements().map((element) => ({ ...element }));
	},

	/**
	 * The SVG Attach… uploads (drawingFile.js), loaded back as Excalidraw
	 * loads a dropped file: its text, the elements in drawing order, and how
	 * light each embedded image is.
	 */
	async attachmentSvg() {
		const { api, lib } = up;
		const file = await drawingFile(lib, api, "harness", "svg");
		const text = await file.text();
		const loaded = await lib.loadFromBlob(new Blob([text], { type: "image/svg+xml" }), null, null);
		const images = {};
		for (const element of loaded.elements) {
			if (element.type === "image") images[element.id] = await lightShare(loaded.files[element.fileId].dataURL);
		}
		return {
			name: file.name,
			svg: text,
			elements: loaded.elements.map(({ id, type, link, customData, x, y, width, height, points }) => ({
				id,
				type,
				link,
				customData,
				x,
				y,
				width,
				height,
				points,
			})),
			lightShare: images,
			// Each card's light image as the SVG it is drawn from, by link.
			cardSvgs: Object.fromEntries(
				await Promise.all(api.getSceneElements().filter(isCard).map(async (element) => [element.link, await cardSvg(element)])),
			),
		};
	},

	/**
	 * Mounts ExcalidrawIsland with onChange/onViewport spies for verifying
	 * viewport locality and in-place remote scene updates without remounting.
	 */
	async excalidrawSync(skeletons = []) {
		reset("/excalidraw");
		setMode(false);
		const excalidrawMod = await import("@excalidraw/excalidraw");
		const elements = excalidrawMod.convertToExcalidrawElements(skeletons);
		syncState = {
			api: null,
			lib: null,
			mounts: 0,
			sceneChanges: [],
			viewportChanges: [],
			pending: false,
		};
		island = new ExcalidrawIsland({
			target: stage,
			props: {
				drawing: {
					id: "sync-doc",
					clientKey: "sync-slot-1",
					scene: { elements, appState: { viewBackgroundColor: "#ffffff" } },
					files: {},
				},
				dark: false,
				onReady: (api, lib) => {
					syncState.api = api;
					syncState.lib = lib;
					syncState.mounts++;
				},
				onChange: (id, content) => syncState.sceneChanges.push({ id, content }),
				onViewport: (id, vp) => syncState.viewportChanges.push({ id, vp }),
				onPending: (p) => {
					syncState.pending = Boolean(p);
				},
			},
		});
		await until(() => syncState?.api, "Excalidraw sync harness didn't mount");
		teardown = () => {
			island.$destroy();
			island = null;
			syncState = null;
		};
	},

	/** Updates only the local viewport on the sync island and flushes its debounce. */
	syncPanZoom({ scrollX, scrollY, zoom }) {
		syncState.api.updateScene({ appState: { scrollX, scrollY, zoom: { value: zoom } } });
		island.flush();
	},

	/** Triggers a real local Excalidraw content onChange without flushing its 250ms debounce. */
	async syncTouchLocalPending() {
		const extra = syncState.lib.convertToExcalidrawElements([
			{ type: "rectangle", x: 10, y: 10, width: 40, height: 40 },
		]);
		syncState.api.updateScene({
			elements: [...syncState.api.getSceneElementsIncludingDeleted(), ...extra],
		});
		await until(() => syncState.pending, "local Excalidraw edit did not report pending=true", 1500);
		return syncState.pending;
	},

	/** Reads ExcalidrawIsland's current reported pending flag without flushing. */
	syncPending() {
		return Boolean(syncState?.pending);
	},

	/** Applies a remote scene in place via ExcalidrawIsland.applyRemoteScene. */
	syncApplyRemote(skeletons, { viewBackgroundColor, files = {} } = {}) {
		const elements = syncState.lib.convertToExcalidrawElements(skeletons);
		const appState = viewBackgroundColor !== undefined ? { viewBackgroundColor } : {};
		island.applyRemoteScene({ elements, appState }, files);
	},

	/** Flushes ExcalidrawIsland's buffered onChange timer and inspects sync state. */
	syncSnapshot() {
		island.flush();
		const { scrollX, scrollY, zoom, viewBackgroundColor } = syncState.api.getAppState();
		return {
			mounts: syncState.mounts,
			viewport: { scrollX, scrollY, zoom: zoom.value },
			viewBackgroundColor,
			elements: syncState.api.getSceneElements().map((e) => ({ id: e.id, type: e.type, text: e.text })),
			fileIds: Object.keys(syncState.api.getFiles?.() ?? {}).sort(),
			sceneChangeCount: syncState.sceneChanges.length,
			viewportChangeCount: syncState.viewportChanges.length,
			lastViewport: syncState.viewportChanges.at(-1)?.vp ?? null,
		};
	},

	syncClearChanges() {
		syncState.sceneChanges.length = 0;
		syncState.viewportChanges.length = 0;
	},

	/** Mounts the app's CyberChef frame on `recipe`; resolves once it is ready. */
	cyberchef(recipe) {
		reset("/cyberchef");
		chef = { adapter: null, frame: null, changes: [], pending: false };
		const frame = new ChefFrame({ target: stage, props: { recipe } });
		chef.frame = frame;
		const ready = new Promise((resolve, reject) => {
			frame.$on("ready", (event) => {
				chef.adapter = event.detail.adapter;
				resolve();
			});
			frame.$on("error", (event) => reject(event.detail.error));
		});
		frame.$on("change", (event) => chef?.changes.push(event.detail));
		frame.$on("pending", (event) => {
			if (chef) chef.pending = Boolean(event.detail);
		});
		for (const name of ["saveRecipe", "loadRecipe", "error"]) frame.$on(name, () => record(name));
		teardown = () => {
			frame.$destroy();
			chef = null;
		};
		return ready;
	},

	chefPending() {
		return Boolean(chef?.pending);
	},

	/** Updates the mounted ChefFrame's recipe prop (e.g. bumped remoteVersion) and waits until settled. */
	async reloadChefRecipe(recipe) {
		chef.frame.$set({ recipe });
		await chef.frame.settled();
	},

	/** Flushes ChefFrame's snapshot and returns the number of emitted `change` events. */
	async flushChefChanges() {
		await chef.frame.flush();
		return chef.changes.length;
	},

	clearChefChanges() {
		chef.changes.length = 0;
	},

	/** The adapter ChefFrame made, for the adapter checks. */
	chef: () => chef?.adapter,

	/** Inserts a pair's raw text as the CyberChef page's Insert does: through the inbox. */
	async insertPair(raw) {
		chefInbox.update((list) => [...list, pairText(raw)]);
		await drainInbox(chefInbox, chef.adapter);
	},
};

window.harnessReady = true;
