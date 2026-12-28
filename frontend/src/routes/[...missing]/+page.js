// A page the app no longer has goes Home: a window saved on Workshop or an
// extension page (open_windows, window_restore.go) reopens on it.
import { redirect } from "@sveltejs/kit";

export const prerender = false;

export function load() {
	redirect(307, "/");
}
