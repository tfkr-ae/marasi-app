// App-bound navigation helpers over SvelteKit's `goto` and `preloadCode`.
import { goto, preloadCode } from "$app/navigation";
import {
	createRoutePreloader,
	navigateKeepingFocus,
	scheduleRoutePreloads as scheduleCore,
} from "./navigationCore.js";

export function goToRoute(path, options = {}) {
	return navigateKeepingFocus(path, options, { navigate: goto });
}

export const preloadRoute = createRoutePreloader(preloadCode);

export function scheduleRoutePreloads(options = {}) {
	return scheduleCore({ preload: preloadRoute, ...options });
}
