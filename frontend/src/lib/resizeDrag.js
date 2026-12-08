// Smooth, rAF-coalesced pointer drag controller for drawers, docks, and
// splitters. During a drag:
//   - Multiple pointermove events within a single display frame are coalesced
//     to one `onFrame(clientX, clientY)` call inside requestAnimationFrame.
//   - A single fixed transparent shield <div> is appended to document.body to
//     lock the resize cursor globally, suppress text selection, prevent :hover
//     style recalculations across the DOM, and stop iframes from swallowing
//     pointer events — without toggling an attribute/class on <html> (which
//     would invalidate styles across the entire document).
//   - `onEnd(clientX, clientY)` fires once on release/cancel/blur so callers
//     can commit the final dimension to Svelte stores and persistence once.

/**
 * Mounts a single transparent fixed drag shield over the viewport for `axis`
 * ("col" | "row"). Returns a cleanup function that removes it.
 */
export function mountDragShield(axis = "col", doc = typeof document !== "undefined" ? document : null) {
	if (!doc?.body || typeof doc.createElement !== "function") return () => {};
	const shield = doc.createElement("div");
	shield.style.cssText =
		`position:fixed;inset:0;z-index:2147483647;background:transparent;` +
		`cursor:${axis === "row" ? "row-resize" : "col-resize"};` +
		`user-select:none;-webkit-user-select:none;touch-action:none;`;
	doc.body.appendChild(shield);
	return () => shield.remove();
}

/**
 * Starts a pointer-drag resize session.
 * Returns a `cancel()` function (safe to call from `onDestroy`).
 */
export function startResizeDrag({
	axis = "col",
	startX = 0,
	startY = 0,
	onFrame,
	onEnd,
	win = typeof window !== "undefined" ? window : null,
	doc = typeof document !== "undefined" ? document : null,
	raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb) => setTimeout(cb, 0),
	caf = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout,
} = {}) {
	if (!win) return () => {};

	let active = true;
	let frameId = 0;
	let latestX = startX;
	let latestY = startY;
	let moved = false;

	const removeShield = mountDragShield(axis, doc);

	function flush() {
		frameId = 0;
		if (!active) return;
		onFrame?.(latestX, latestY);
	}

	function onMove(event) {
		latestX = event.clientX;
		latestY = event.clientY;
		moved = true;
		if (!frameId) {
			frameId = raf(flush);
		}
	}

	function finish(event) {
		if (!active) return;
		active = false;
		if (event && typeof event.clientX === "number" && typeof event.clientY === "number") {
			latestX = event.clientX;
			latestY = event.clientY;
		}
		if (frameId) {
			caf(frameId);
			frameId = 0;
		}
		cleanupListeners();
		removeShield();
		onEnd?.(latestX, latestY, { moved });
	}

	function cleanupListeners() {
		win.removeEventListener("pointermove", onMove);
		win.removeEventListener("pointerup", finish);
		win.removeEventListener("pointercancel", finish);
		win.removeEventListener("blur", finish);
	}

	win.addEventListener("pointermove", onMove, { passive: true });
	win.addEventListener("pointerup", finish);
	win.addEventListener("pointercancel", finish);
	win.addEventListener("blur", finish);

	return () => finish();
}
