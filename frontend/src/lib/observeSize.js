// Lightweight ResizeObserver Svelte action to replace Svelte 4's
// `bind:clientWidth`/`bind:clientHeight`/`bind:offsetHeight` bindings.
// Svelte 4 implements dimension bindings by injecting a hidden <iframe> per
// bound element, adding iframe mount overhead and forcing extra layouts on
// every route open and resize. `observeSize` reads sizes from ResizeObserver
// entries without creating iframes or forcing synchronous layout reads.

function readEntrySize(entry, box) {
	if (box === "border-box") {
		const size = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
		if (size) {
			return { width: size.inlineSize, height: size.blockSize };
		}
		const target = entry.target;
		return { width: target.offsetWidth, height: target.offsetHeight };
	}
	const size = Array.isArray(entry.contentBoxSize) ? entry.contentBoxSize[0] : entry.contentBoxSize;
	if (size) {
		return { width: size.inlineSize, height: size.blockSize };
	}
	return { width: entry.contentRect.width, height: entry.contentRect.height };
}

function readInitialSize(node, box) {
	if (box === "border-box") {
		return { width: node.offsetWidth, height: node.offsetHeight };
	}
	return { width: node.clientWidth, height: node.clientHeight };
}

/**
 * Svelte action: `use:observeSize={{ onWidth, onHeight, onResize, box: "content-box" | "border-box" }}`.
 */
export function observeSize(node, options = {}) {
	let opts = options;
	let lastWidth = -1;
	let lastHeight = -1;

	function emit(width, height) {
		const wChanged = width !== lastWidth;
		const hChanged = height !== lastHeight;
		if (!wChanged && !hChanged) return;
		lastWidth = width;
		lastHeight = height;
		if (wChanged) opts.onWidth?.(width);
		if (hChanged) opts.onHeight?.(height);
		opts.onResize?.({ width, height });
	}

	const box = opts.box === "border-box" ? "border-box" : "content-box";
	const initial = readInitialSize(node, box);
	emit(initial.width, initial.height);

	let observer = null;
	if (typeof ResizeObserver !== "undefined") {
		observer = new ResizeObserver((entries) => {
			const entry = entries[entries.length - 1];
			if (!entry) return;
			const { width, height } = readEntrySize(entry, box);
			emit(width, height);
		});
		try {
			observer.observe(node, { box });
		} catch {
			observer.observe(node);
		}
	}

	return {
		update(next) {
			opts = next ?? {};
		},
		destroy() {
			observer?.disconnect();
		},
	};
}
