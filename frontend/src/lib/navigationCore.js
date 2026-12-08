// Pure navigation helpers (no SvelteKit virtual imports so node:test can test them directly).

export const PRELOAD_ROUTES = [
	"/ledger",
	"/launchpad",
	"/armory",
	"/logbook",
	"/checkpoint",
	"/settings",
	"/compass",
	"/workshop",
	"/excalidraw",
	"/cyberchef",
];

/**
 * Navigates to `path` without SvelteKit's extra `body.focus()` forced layout.
 * Blurs any focused element first so persistent shell controls don't keep focus.
 */
export function navigateKeepingFocus(path, options, { doc = typeof document !== "undefined" ? document : null, navigate }) {
	if (doc?.activeElement && doc.activeElement !== doc.body) {
		doc.activeElement.blur?.();
	}
	return navigate(path, { keepFocus: true, ...options });
}

/**
 * Creates a deduplicated preloader over `preloadFn` (e.g. SvelteKit's `preloadCode`).
 */
export function createRoutePreloader(preloadFn) {
	const preloaded = new Set();
	return function preload(path) {
		if (!path || preloaded.has(path)) return Promise.resolve();
		preloaded.add(path);
		return Promise.resolve(preloadFn(path)).catch((err) => {
			preloaded.delete(path);
			console.error(`Preloading ${path} failed:`, err);
		});
	};
}

/**
 * Preloads the first route immediately, then warms remaining routes one per
 * idle slice so startup stays fast while first visits to every page are warm.
 * Returns a cancel function.
 */
export function scheduleRoutePreloads({
	routes = PRELOAD_ROUTES,
	preload,
	initialDelayMs = 200,
	stepDelayMs = 100,
	scheduleIdle = defaultScheduleIdle,
	cancelIdle = defaultCancelIdle,
	setTimer = setTimeout,
	clearTimer = clearTimeout,
} = {}) {
	let cancelled = false;
	let idleHandle = null;
	let timerHandle = null;
	const [first, ...rest] = routes;
	if (first) preload(first);

	let index = 0;
	function enqueue(delayMs) {
		if (cancelled || index >= rest.length) return;
		const runIdle = () => {
			timerHandle = null;
			if (cancelled || index >= rest.length) return;
			idleHandle = scheduleIdle(next);
		};
		if (delayMs > 0) {
			timerHandle = setTimer(runIdle, delayMs);
		} else {
			runIdle();
		}
	}

	function next() {
		idleHandle = null;
		if (cancelled || index >= rest.length) return;
		const route = rest[index++];
		Promise.resolve(preload(route)).finally(() => {
			enqueue(stepDelayMs);
		});
	}

	if (rest.length > 0) {
		enqueue(initialDelayMs);
	}

	return () => {
		cancelled = true;
		if (timerHandle != null) {
			clearTimer(timerHandle);
			timerHandle = null;
		}
		if (idleHandle != null) {
			cancelIdle(idleHandle);
			idleHandle = null;
		}
	};
}

function defaultScheduleIdle(cb) {
	if (typeof requestIdleCallback === "function") {
		return { kind: "idle", id: requestIdleCallback(cb, { timeout: 1500 }) };
	}
	return { kind: "timer", id: setTimeout(cb, 120) };
}

function defaultCancelIdle(handle) {
	if (!handle) return;
	if (handle.kind === "idle" && typeof cancelIdleCallback === "function") {
		cancelIdleCallback(handle.id);
	} else {
		clearTimeout(handle.id);
	}
}
