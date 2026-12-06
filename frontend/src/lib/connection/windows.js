// Opening connection windows (window_open.go): New Window on this window's
// connection, and Open in New Window on a picked one. Only where the app
// opens more windows (windowsShown: the desktop app, not iOS, Android or the
// server build); elsewhere they do nothing.
import { get } from "svelte/store";
import { OpenConnectionWindow, OpenNewWindow } from "../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { windowsShown } from "../platform.js";
import { toastError } from "../toasts.js";

/** Opens another window on this window's connection. */
export function openNewWindow(toastStore) {
	if (!get(windowsShown)) return;
	OpenNewWindow().catch((error) => toastError(toastStore, "Couldn't open a window", error));
}

/** Opens a window on connection `id`. */
export function openConnectionWindow(id, toastStore) {
	if (!get(windowsShown)) return;
	OpenConnectionWindow(id).catch((error) => toastError(toastStore, "Couldn't open a window", error));
}
