// The app may not start on an interface: one that hangs it would do so again.
import { redirect } from "@sveltejs/kit";
import { get } from "svelte/store";
import { appState } from "../../../stores.js";

export const prerender = false;

export function load() {
	if (!get(appState).started) redirect(307, "/");
}
