// App-bound navigation helpers over SvelteKit's `goto` and `preloadCode`.
import { goto, preloadCode } from "$app/navigation";
import {
	PRELOAD_ROUTES,
	createRoutePreloader,
	navigateKeepingFocus,
	scheduleRoutePreloads as scheduleCore,
} from "./navigationCore.js";

export { PRELOAD_ROUTES };

export function goToRoute(path, options = {}) {
	return navigateKeepingFocus(path, options, { navigate: goto });
}

export const preloadRoute = createRoutePreloader(preloadCode);

export function scheduleRoutePreloads(options = {}) {
	return scheduleCore({ preload: preloadRoute, ...options });
}
