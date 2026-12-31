// Guards against the Svelte 4 outro teardown leak in Skeleton modals:
// when Skeleton's <Modal> closes, its 150 ms out-transition adds the modal
// body's active block to Svelte's `outroing` set before `$modalStore` empties.
// A modal whose root uses `{#if $modalStore[0] && ...} {:else if $modalStore[0]}`
// compiles to `select_block_type()`, sets `current_block_type_index = -1` while
// `transition_out()` returns early, and then `d()` skips destroying the active
// branch — leaking child store subscriptions, DOM nodes, and event listeners.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile, parse } from "svelte/compiler";
import * as svelteInternal from "svelte/internal";
import { writable } from "svelte/store";

const FRONTEND_SRC = fileURLToPath(new URL("../..", import.meta.url));
const ROUTES_DIR = resolve(FRONTEND_SRC, "routes");

function registeredLazyModals() {
	const layout = readFileSync(resolve(ROUTES_DIR, "+layout.svelte"), "utf8");
	const imports = [...layout.matchAll(/lazyModal\(\(\) => import\("([^"]+)"\)/g)].map((m) => m[1]);
	return [...new Set(imports)].map((rel) => ({
		rel,
		fullPath: resolve(ROUTES_DIR, rel),
	}));
}

function rootFragmentOf(compiledCode) {
	const start = compiledCode.lastIndexOf("function create_fragment(ctx)");
	assert.notEqual(start, -1, "compiled component missing create_fragment");
	const end = compiledCode.indexOf("function instance(", start);
	return end === -1 ? compiledCode.slice(start) : compiledCode.slice(start, end);
}

// Minimal DOM shim sufficient to mount and destroy compiled Svelte 4 fragments
// with out-transitions and DOM event listeners in Node, restoring globals in finally.
function withFakeDOM(fn) {
	const saved = {
		document: globalThis.document,
		window: globalThis.window,
		CustomEvent: globalThis.CustomEvent,
		requestAnimationFrame: globalThis.requestAnimationFrame,
		svelteNow: svelteInternal.now,
		svelteRaf: svelteInternal.raf,
	};
	let clockMs = 1000;
	const rafQueue = [];
	const liveListeners = new Set();

	class FakeNode {
		constructor(type, value = "") {
			this.nodeType = type;
			this.data = value;
			this.parentNode = null;
			this.childNodes = [];
			this.attributes = new Map();
			this.listeners = new Map();
		}
		appendChild(child) {
			return this.insertBefore(child, null);
		}
		insertBefore(child, anchor) {
			if (child.parentNode) child.parentNode.removeChild(child);
			child.parentNode = this;
			const idx = anchor ? this.childNodes.indexOf(anchor) : -1;
			if (idx === -1) this.childNodes.push(child);
			else this.childNodes.splice(idx, 0, child);
			return child;
		}
		removeChild(child) {
			const idx = this.childNodes.indexOf(child);
			if (idx !== -1) this.childNodes.splice(idx, 1);
			child.parentNode = null;
			return child;
		}
		addEventListener(type, handler) {
			if (!this.listeners.has(type)) this.listeners.set(type, new Set());
			this.listeners.get(type).add(handler);
			liveListeners.add({ node: this, type, handler });
		}
		removeEventListener(type, handler) {
			this.listeners.get(type)?.delete(handler);
			for (const entry of liveListeners) {
				if (entry.node === this && entry.type === type && entry.handler === handler) {
					liveListeners.delete(entry);
					break;
				}
			}
		}
		dispatchEvent() {
			return true;
		}
		getAttribute(name) {
			return this.attributes.has(name) ? this.attributes.get(name) : null;
		}
		setAttribute(name, value) {
			this.attributes.set(name, String(value));
		}
		removeAttribute(name) {
			this.attributes.delete(name);
		}
	}

	const document = {
		createElement: (tag) => new FakeNode(1, tag),
		createTextNode: (text) => new FakeNode(3, text),
		createComment: (text) => new FakeNode(8, text),
		head: new FakeNode(1, "head"),
		body: new FakeNode(1, "body"),
	};
	const raf = (cb) => {
		rafQueue.push(cb);
		return rafQueue.length;
	};
	const advanceRaf = (ms) => {
		clockMs += ms;
		const pending = rafQueue.splice(0, rafQueue.length);
		for (const cb of pending) cb(clockMs);
	};

	globalThis.document = document;
	globalThis.window = {
		document,
		requestAnimationFrame: raf,
		performance: { now: () => clockMs },
	};
	globalThis.CustomEvent = class CustomEvent {
		constructor(type, init = {}) {
			this.type = type;
			this.detail = init.detail;
		}
	};
	globalThis.requestAnimationFrame = raf;
	svelteInternal.set_now(() => clockMs);
	svelteInternal.set_raf(raf);

	return Promise.resolve()
		.then(() => fn({ document, liveListeners, advanceRaf }))
		.finally(() => {
			svelteInternal.set_now(saved.svelteNow);
			svelteInternal.set_raf(saved.svelteRaf);
			for (const k of ["document", "window", "CustomEvent", "requestAnimationFrame"]) {
				if (saved[k] === undefined) delete globalThis[k];
				else globalThis[k] = saved[k];
			}
		});
}

// Compiles a self-contained Svelte 4 component string to a class executable
// directly in Node with explicit bindings passed via `bindings`.
function compileComponent(source, filename, bindings = {}) {
	const { js } = compile(source, { filename, css: "none" });
	// Rewrite `import { ... } from "svelte/internal"` and `import { ... } from "svelte"`
	// to destructure from injected runtime objects.
	const rewritten = js.code
		.replace(/import\s+["']svelte\/internal\/disclose-version["'];?/g, "")
		.replace(/import\s*\{([^}]+)\}\s*from\s*["']svelte\/internal["'];?/g, (_, names) => {
			const mapped = names.replace(/\bas\b/g, ":");
			return `const {${mapped}} = __svelteInternal;`;
		})
		.replace(/import\s*\{([^}]+)\}\s*from\s*["']svelte["'];?/g, (_, names) => {
			const mapped = names.replace(/\bas\b/g, ":");
			return `const {${mapped}} = __svelte;`;
		})
		.replace(/export\s+default\s+/, "return ");
	const argNames = ["__svelteInternal", "__svelte", ...Object.keys(bindings)];
	const argValues = [
		svelteInternal,
		{
			onMount: svelteInternal.onMount,
			onDestroy: svelteInternal.onDestroy,
			tick: svelteInternal.tick,
		},
		...Object.values(bindings),
	];
	return new Function(...argNames, rewritten)(...argValues);
}

function hasModalStoreInRootElseIf(src, filename) {
	const ast = parse(src, { filename });
	for (const node of ast.html?.children ?? []) {
		if (node.type !== "IfBlock" || !node.else) continue;
		const exprSrc = src.slice(node.expression.start, node.expression.end);
		if (exprSrc.includes("$modalStore")) return true;
	}
	return false;
}

test("no lazy modal in +layout.svelte uses a root {#if $modalStore ...} {:else ...} block", () => {
	const modals = registeredLazyModals();
	assert.ok(modals.length >= 20, `expected at least 20 registered lazy modals, found ${modals.length}`);
	assert.ok(
		modals.some((m) => m.rel.endsWith("/ProjectModal.svelte")),
		"ProjectModal.svelte must be registered in +layout.svelte",
	);

	const offenders = [];
	for (const { rel, fullPath } of modals) {
		const src = readFileSync(fullPath, "utf8");
		if (hasModalStoreInRootElseIf(src, fullPath)) {
			offenders.push(`${rel}: root {#if $modalStore[0] ...} {:else ...} leaks children during Skeleton's modal outro`);
		}
	}
	assert.deepEqual(offenders, [], offenders.join("\n"));

	// Compile ProjectModal itself and confirm its root fragment destroys `if_block` unconditionally.
	const projectPath = resolve(FRONTEND_SRC, "lib/components/ProjectModal.svelte");
	const { js } = compile(readFileSync(projectPath, "utf8"), { filename: projectPath, css: "none" });
	const projectRootFrag = rootFragmentOf(js.code);
	assert.doesNotMatch(projectRootFrag, /function select_block_type/);
	assert.match(projectRootFrag, /if \(if_block\) if_block\.d\(detaching\);/);
});

test("ProjectModal unsubscribes projectStore.onChanged on destroy and LazyModal cancels in-flight loads", () => {
	const projectSrc = readFileSync(resolve(FRONTEND_SRC, "lib/components/ProjectModal.svelte"), "utf8");
	assert.match(projectSrc, /onMount\(\(\) => \{[\s\S]*?return projectStore\.onChanged\(/);
	const lazySrc = readFileSync(resolve(FRONTEND_SRC, "lib/components/LazyModal.svelte"), "utf8");
	assert.match(lazySrc, /onDestroy\(\(\) => \{[\s\S]*?destroyed\s*=\s*true/);
	assert.match(lazySrc, /if \(destroyed \|\| activeLoad !== current\) return;/);
});

test("nested {#if $modalStore[0]} tears down child subscriptions, DOM listeners, and onChanged watchers across 10 close cycles (while root {:else if $modalStore[0]} leaks)", async () => {
	await withFakeDOM(async ({ document, liveListeners, advanceRaf }) => {
		const modalStore = writable([]);
		const phoneWidth = writable(false);

		// Track active subscribers on a module-level store (like `mobile` in platform.js).
		let mobileSubscribers = 0;
		const mobileBase = writable(false);
		const mobile = {
			subscribe(run) {
				mobileSubscribers += 1;
				const unsub = mobileBase.subscribe(run);
				return () => {
					mobileSubscribers -= 1;
					unsub();
				};
			},
		};

		// Track `projectStore.onChanged` watchers and fired `list()` calls.
		const watchers = new Set();
		let listCalls = 0;
		const projectStore = {
			onChanged(handler) {
				watchers.add(handler);
				return () => watchers.delete(handler);
			},
			emitChanged() {
				for (const fn of [...watchers]) fn();
			},
		};

		const ChildFilter = compileComponent(
			`<script>
				export let value = "";
				$: hidden = $mobile;
			</script>
			<input data-hidden={hidden} bind:value />`,
			"ChildFilter.svelte",
			{ mobile },
		);

		const makeModal = (useBrokenElseIf) =>
			compileComponent(
				`<script>
					import { onMount } from "svelte";
					let filter = "";
					onMount(() => projectStore.onChanged(() => {
						if ($modalStore[0]) listCalls();
					}));
					function onClose() {}
				</script>
				${
					useBrokenElseIf
						? `{#if $modalStore[0] && $phoneWidth}
								<div><ChildFilter bind:value={filter} /><button on:click={onClose}>Close</button></div>
							{:else if $modalStore[0]}
								<div><ChildFilter bind:value={filter} /><button on:click={onClose}>Close</button></div>
							{/if}`
						: `{#if $modalStore[0]}
								{#if $phoneWidth}
									<div><ChildFilter bind:value={filter} /><button on:click={onClose}>Close</button></div>
								{:else}
									<div><ChildFilter bind:value={filter} /><button on:click={onClose}>Close</button></div>
								{/if}
							{/if}`
				}`,
				useBrokenElseIf ? "BrokenModal.svelte" : "FixedModal.svelte",
				{ modalStore, phoneWidth, ChildFilter, projectStore, listCalls: () => (listCalls += 1) },
			);

		// Parent host mimicking Skeleton's <Modal> with an out-transition.
		const makeHost = (InnerModal) =>
			compileComponent(
				`<script>
					function outFade() {
						return { duration: 150 };
					}
				</script>
				{#if $modalStore.length > 0}
					<div out:outFade|global>
						<InnerModal />
					</div>
				{/if}`,
				"SkeletonHost.svelte",
				{ modalStore, InnerModal },
			);

		async function runCycles(useBrokenElseIf, count) {
			mobileSubscribers = 0;
			watchers.clear();
			listCalls = 0;
			liveListeners.clear();

			const target = document.createElement("div");
			const Host = makeHost(makeModal(useBrokenElseIf));
			const host = new Host({ target });

			for (let i = 0; i < count; i++) {
				modalStore.set([{ component: "Project" }]);
				await svelteInternal.tick();
				modalStore.set([]);
				await svelteInternal.tick();
				// Complete Skeleton's 150 ms out-transition.
				advanceRaf(200);
				await svelteInternal.tick();
			}

			projectStore.emitChanged();
			const result = {
				mobileSubscribers,
				watchers: watchers.size,
				liveListeners: liveListeners.size,
				listCalls,
			};
			host.$destroy();
			return result;
		}

		// Control: the old root `{#if $modalStore[0] && $phoneWidth} {:else if $modalStore[0]}` leaks every cycle
		// (1 child store subscription + 2 DOM listeners per close: input's bind:value + button's on:click).
		const broken = await runCycles(true, 3);
		assert.equal(broken.mobileSubscribers, 3, "control should reproduce leaked child store subscriptions");
		assert.equal(broken.liveListeners, 6, "control should reproduce leaked DOM event listeners");

		// Fix: single outer `{#if $modalStore[0]}` leaks 0 subscribers, 0 listeners, 0 watchers across 10 cycles.
		const fixed = await runCycles(false, 10);
		assert.deepEqual(fixed, {
			mobileSubscribers: 0,
			watchers: 0,
			liveListeners: 0,
			listCalls: 0,
		});
	});
});
