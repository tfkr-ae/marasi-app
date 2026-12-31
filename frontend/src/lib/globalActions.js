// Operations shared by the global menu actions and the dashboard buttons.
import { chromeErrorText } from "./startChrome.js";
import { goToRoute } from "./navigation.js";
import { get } from "svelte/store";
import { SaveFileAs, CopyCertToClipboard } from "./bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createCertificateActions } from "./certificate.js";
import { listenerEndpoint, listenerStart } from "./listenerInterfaces.js";
import { service } from "./service/index.js";
import { isSuperseded } from "./service/errors.js";
import { setWindowTitle } from "./runtime.js";
import { checkpointHeldModal } from "./checkpointHeld.js";
import { marasiConfig } from "../stores.js";
import { homeStore } from "../stores/homeStore.js";
import { loadedProject, projectStore } from "../stores/projectStore.js";
import { projectTarget } from "../stores/projectApi.js";

import { toastDone, toastError } from "./toasts.js";
// Starts or moves the service's proxy listener. The app's default port falls
// back to a free one when it is taken, as the app's instance does.
export function setupListener(r, toastStore) {
	const fallback = String(r.port) === String(get(marasiConfig).DefaultPort || "8080");
	return homeStore
		.setListener(r.addr, r.port, { fallback })
		.then((listener) => {
			toastDone(toastStore, "Listening on " + listenerEndpoint(listener));
			return listener;
		})
		.catch((err) => {
			if (isSuperseded(err)) return null;
			console.error("Setting up the listener failed:", err);
			toastError(toastStore, "Failed to set up the listener on " + r.addr + ":" + r.port);
			return null;
		});
}

// Stops the service's proxy listener without stopping the service.
export function stopListener(toastStore) {
	return homeStore
		.stopListener()
		.then((listener) => {
			toastDone(toastStore, "Listener stopped");
			return listener;
		})
		.catch((err) => {
			if (isSuperseded(err)) return null;
			console.error("Stopping the listener failed:", err);
			toastError(toastStore, "Failed to stop the listener");
			return null;
		});
}

// Starts the service's proxy listener on its last active address and port,
// or the app's default listener when none has run in this session.
export function startListener(toastStore) {
	const state = get(homeStore);
	const target = listenerStart(state.listener, get(marasiConfig), state.lastListener);
	return setupListener({ addr: target.address, port: target.port }, toastStore);
}

// Stops the proxy listener while active, or starts it again while off.
export function toggleListener(toastStore) {
	const state = get(homeStore);
	if (state.listenerBusy) return Promise.resolve(null);
	return state.listener.status ? stopListener(toastStore) : startListener(toastStore);
}

/**
 * Opens the project `r` (a listed project's `{path}`, or typed text: a
 * path or a name in the service's projects; see projectTarget) on the
 * service and loads it (projectStore). The opening screen shows a slow
 * or failed open; a toastStore announces the open, and a modalStore shows
 * a refusal over held Checkpoint items. Resolves to the project that
 * opened, `{name, path}`, or null.
 */
export function openProjectFile(r, toastStore, modalStore) {
	return settle(projectStore.open(projectTarget(r)), toastStore, modalStore);
}

/** Creates the New Project modal's `target` ({name} or {path}) and opens it. */
export function createProject(target, toastStore, modalStore) {
	return settle(projectStore.open(target), toastStore, modalStore, "Created");
}

/** Re-runs the last open, for the opening screen's Try again. */
export function retryOpen(toastStore, modalStore) {
	return settle(projectStore.retry(), toastStore, modalStore);
}

/** Leaves the opening screen's failure for the project still open. */
export function stayInProject(toastStore, modalStore) {
	return settle(projectStore.stay(), toastStore, modalStore);
}

// Shows what an open ended in.
async function settle(opening, toastStore, modalStore, verb = "Opened") {
	try {
		const result = await opening;
		if (result?.status === "held") modalStore.trigger(heldModal());
		if (result?.status !== "opened") return null;
		setWindowTitle(result.project.name);
		goToRoute("/");
		toastDone(toastStore, verb + " " + result.project.name + " project");
		return result.project;
	} catch (err) {
		if (!isSuperseded(err)) {
			console.error("Opening project failed:", err);
			toastError(toastStore, "Couldn't open the project", err?.message ?? err);
		}
		return null;
	}
}

// The refusal over held Checkpoint items, which ⌘⌥O closes again.
const heldModal = () => ({
	...checkpointHeldModal(() => {
		// An open waiting for the items covers the page.
		projectStore.uncover();
		goToRoute("/checkpoint");
	}),
	toggleAction: "global.open-project",
});

/**
 * Opens the project picker, or, while Checkpoint holds items, the refusal
 * the switch would end in.
 */
export async function openProjectPicker(toastStore, modalStore) {
	const held = await projectStore.held().catch(() => []);
	if (get(modalStore)[0]) return;
	modalStore.trigger(held.length ? heldModal() : projectModal(toastStore, modalStore));
}

export function projectModal(toastStore, modalStore) {
	return {
		type: "component",
		component: "Project",
		toggleAction: "global.open-project",
		title: "Projects",
		response: (r) => {
			if (r) openProjectFile(r, toastStore, modalStore);
		},
	};
}

// The New Project modal, refused like the picker while Checkpoint holds items.
export async function openNewProject(toastStore, modalStore) {
	const held = await projectStore.held().catch(() => []);
	if (get(modalStore)[0]) return;
	modalStore.trigger(
		held.length
			? { ...heldModal(), toggleAction: "global.new-project" }
			: {
					type: "component",
					component: "NewProject",
					toggleAction: "global.new-project",
					title: "New Project",
					response: (target) => {
						if (target) createProject(target, toastStore, modalStore);
					},
				},
	);
}

// The Export Project modal for the currently open project.
export function openExportProject(toastStore, modalStore, { project } = {}) {
	const current = project ?? get(loadedProject);
	if (!current || get(modalStore)[0]) return;
	modalStore.trigger({
		type: "component",
		component: "ExportProject",
		toggleAction: "global.export-project",
		title: "Export Project",
		meta: { project: current },
	});
}

export function listenerModal(toastStore) {
	return {
		type: "component",
		component: "Interface",
		toggleAction: "global.setup-listener",
		title: "Setup Listener",
		response: (r) => {
			if (!r) return;
			if (r.action === "stop") stopListener(toastStore);
			else setupListener(r, toastStore);
		},
	};
}

const certificate = createCertificateActions({
	client: service,
	saveFileAs: SaveFileAs,
	copyCertToClipboard: CopyCertToClipboard,
});

export async function downloadCertificate(toastStore) {
	try {
		const saved = await certificate.download();
		if (saved) {
			toastDone(toastStore, "Certificate saved");
		}
	} catch (err) {
		toastError(toastStore, "Failed to save the certificate", err);
	}
}

export async function copyCertificate(toastStore) {
	try {
		await certificate.copy();
		toastDone(toastStore, "Certificate copied");
	} catch (err) {
		toastError(toastStore, "Failed to copy the certificate", err);
	}
}

// chromeError returns a rejection handler for the Chrome calls, toasting
// why Chrome didn't start, or fallback (chromeErrorText).
export function chromeError(toastStore, fallback) {
	return (error) => {
		toastError(toastStore, chromeErrorText(error, fallback));
	};
}
