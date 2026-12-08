import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoutePreloader, navigateKeepingFocus, scheduleRoutePreloads } from "./navigationCore.js";

test("navigateKeepingFocus blurs focused non-body element and passes keepFocus: true", () => {
	let blurred = false;
	const calls = [];
	const body = {};
	const activeElement = { blur: () => (blurred = true) };
	navigateKeepingFocus(
		"/ledger",
		{ replaceState: true },
		{
			doc: { body, activeElement },
			navigate: (path, opts) => calls.push([path, opts]),
		},
	);
	assert.equal(blurred, true);
	assert.deepEqual(calls, [["/ledger", { keepFocus: true, replaceState: true }]]);
});

test("createRoutePreloader deduplicates successful preloads and retries after failure", async () => {
	const seen = [];
	let shouldFail = true;
	const preload = createRoutePreloader(async (route) => {
		seen.push(route);
		if (shouldFail) {
			shouldFail = false;
			throw new Error("boom");
		}
	});
	const origError = console.error;
	console.error = () => {};
	try {
		await preload("/armory");
		await preload("/armory");
		await preload("/armory");
	} finally {
		console.error = origError;
	}
	assert.deepEqual(seen, ["/armory", "/armory"]);
});

test("scheduleRoutePreloads loads first route immediately and drains rest via idle callback", async () => {
	const loaded = [];
	const queue = [];
	const cancel = scheduleRoutePreloads({
		routes: ["/ledger", "/launchpad", "/armory"],
		initialDelayMs: 0,
		stepDelayMs: 0,
		preload: (r) => {
			loaded.push(r);
			return Promise.resolve();
		},
		scheduleIdle: (cb) => {
			queue.push(cb);
			return queue.length;
		},
		cancelIdle: () => {},
	});
	assert.deepEqual(loaded, ["/ledger"]);
	assert.equal(queue.length, 1);
	queue.shift()();
	await Promise.resolve();
	await Promise.resolve();
	assert.deepEqual(loaded, ["/ledger", "/launchpad"]);
	cancel();
	while (queue.length) queue.shift()();
	await Promise.resolve();
	assert.deepEqual(loaded, ["/ledger", "/launchpad"]);
});
