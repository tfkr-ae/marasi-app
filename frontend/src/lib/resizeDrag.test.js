import { test } from "node:test";
import assert from "node:assert/strict";
import { startResizeDrag } from "./resizeDrag.js";

function fakeWindow() {
	const listeners = new Map();
	return {
		listeners,
		addEventListener(type, fn) {
			if (!listeners.has(type)) listeners.set(type, new Set());
			listeners.get(type).add(fn);
		},
		removeEventListener(type, fn) {
			listeners.get(type)?.delete(fn);
		},
		emit(type, event) {
			for (const fn of [...(listeners.get(type) ?? [])]) fn(event);
		},
	};
}

function fakeDocument() {
	const children = [];
	return {
		children,
		body: {
			appendChild(el) {
				children.push(el);
			},
		},
		createElement(tag) {
			const el = {
				tag,
				style: { cssText: "" },
				remove() {
					const idx = children.indexOf(el);
					if (idx >= 0) children.splice(idx, 1);
				},
			};
			return el;
		},
	};
}

test("startResizeDrag coalesces multiple pointermoves into one rAF, mounts drag shield, and commits once on release", () => {
	const win = fakeWindow();
	const doc = fakeDocument();
	const rafQueue = [];
	const frames = [];
	const ends = [];

	startResizeDrag({
		axis: "row",
		startX: 100,
		startY: 500,
		win,
		doc,
		raf: (cb) => {
			rafQueue.push(cb);
			return rafQueue.length;
		},
		caf: () => {},
		onFrame: (x, y) => frames.push([x, y]),
		onEnd: (x, y, meta) => ends.push([x, y, meta]),
	});

	assert.equal(doc.children.length, 1);
	assert.match(doc.children[0].style.cssText, /cursor:row-resize/);

	win.emit("pointermove", { clientX: 100, clientY: 480 });
	win.emit("pointermove", { clientX: 100, clientY: 460 });
	win.emit("pointermove", { clientX: 100, clientY: 440 });
	assert.equal(rafQueue.length, 1);
	assert.equal(frames.length, 0);

	rafQueue.shift()();
	assert.deepEqual(frames, [[100, 440]]);

	win.emit("pointerup", { clientX: 100, clientY: 430 });
	assert.equal(doc.children.length, 0);
	assert.deepEqual(ends, [[100, 430, { moved: true }]]);
	assert.equal(win.listeners.get("pointermove").size, 0);
});
