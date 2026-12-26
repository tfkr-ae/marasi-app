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
	win = window,
	doc = document,
	raf = requestAnimationFrame,
	caf = cancelAnimationFrame,
} = {}) {
	let active = true;
	let frameId = 0;
	let latestX = startX;
	let latestY = startY;

	const removeShield = mountDragShield(axis, doc);

	function flush() {
		frameId = 0;
		if (!active) return;
		onFrame?.(latestX, latestY);
	}

	function onMove(event) {
		latestX = event.clientX;
		latestY = event.clientY;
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
		onEnd?.(latestX, latestY);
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

/**
 * Starts a vertical bottom-drawer split drag: pins `drawerEl` at `maxSplit`
 * height and slides it via translate3d on rAF, committing once on release.
 */
export function startSplitDrag({ event, areaEl, drawerEl, initialSplit, maxSplit, clamp, onStart, onCommit }) {
	event.preventDefault();
	const rect = areaEl?.getBoundingClientRect();
	const areaHeight = rect?.height;
	if (!areaHeight || !drawerEl) return null;

	let liveSplit = initialSplit;
	const maxH = Math.round(areaHeight * maxSplit);
	const startH = Math.round(areaHeight * liveSplit);

	onStart?.();
	drawerEl.style.height = `${maxH}px`;
	drawerEl.style.willChange = "transform";
	drawerEl.style.transform = `translate3d(0, ${maxH - startH}px, 0)`;

	return startResizeDrag({
		axis: "row",
		startX: event.clientX,
		startY: event.clientY,
		onFrame: (_x, y) => {
			const next = clamp((rect.bottom - y) / areaHeight);
			if (next === liveSplit) return;
			liveSplit = next;
			drawerEl.style.transform = `translate3d(0, ${maxH - Math.round(areaHeight * next)}px, 0)`;
		},
		onEnd: (_x, y) => {
			const finalSplit = clamp((rect.bottom - y) / areaHeight);
			drawerEl.style.willChange = "";
			drawerEl.style.transform = "";
			onCommit?.(finalSplit);
		},
	});
}
