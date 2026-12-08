import { test } from "node:test";
import assert from "node:assert/strict";
import { observeSize } from "./observeSize.js";

test("observeSize emits initial size and ResizeObserver updates without duplicates", () => {
	let callback = null;
	let disconnected = false;
	const origRO = globalThis.ResizeObserver;
	globalThis.ResizeObserver = class {
		constructor(cb) {
			callback = cb;
		}
		observe() {}
		disconnect() {
			disconnected = true;
		}
	};
	try {
		const widths = [];
		const heights = [];
		const node = { clientWidth: 400, clientHeight: 300, offsetWidth: 400, offsetHeight: 300 };
		const action = observeSize(node, {
			onWidth: (w) => widths.push(w),
			onHeight: (h) => heights.push(h),
		});
		assert.deepEqual(widths, [400]);
		assert.deepEqual(heights, [300]);

		callback([{ target: node, contentRect: { width: 400, height: 300 } }]);
		assert.deepEqual(widths, [400]);
		assert.deepEqual(heights, [300]);

		callback([{ target: node, contentBoxSize: [{ inlineSize: 520, blockSize: 300 }] }]);
		assert.deepEqual(widths, [400, 520]);
		assert.deepEqual(heights, [300]);

		action.destroy();
		assert.equal(disconnected, true);
	} finally {
		globalThis.ResizeObserver = origRO;
	}
});
