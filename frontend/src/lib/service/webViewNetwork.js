// Which addresses the web view may reach on iOS and Android. A frame's policy
// doesn't stop a connection made ahead of time (<link rel="preconnect">), and
// only a web view's proxy does, for everything in it: Interactsh and
// CyberChef's requests as well. So an interface and the open network never
// exist together. While one runs, the web view reaches only the Marasi
// services this page has called; a tool that needs the network stops them all
// first (docs/agents/maps/marasi-service.md).
import { writable } from "svelte/store";

/** `url`'s scheme, host and port, with the port always there. */
function originOf(url) {
	const { protocol, hostname, port } = new URL(url);
	return `${protocol}//${hostname}:${port || (protocol === "https:" ? 443 : 80)}`;
}

const notClosed = (why) => Object.assign(new Error(why), { code: "network_open" });
const inUse = () => Object.assign(new Error("Interface stopped"), { code: "network_in_use" });

/**
 * `limit` resolves to what tells the app's native side, null on a desktop,
 * where the web view connects nowhere by itself. There, `blocked()` resolves to
 * why that isn't so, or "". `limit` takes `{closed, origins, page, turn}`
 * and resolves once that holds. The native side outlives the page, so the number
 * `page()` gives, larger for each later page, and `turn` let it drop a message that comes
 * late. `settle` resolves once the web view has dealt with what the page's
 * frames asked of it so far.
 */
export function createWebViewNetwork({ limit, blocked = async () => "", settle, page }) {
	const origins = new Set();
	// The interfaces that run, or are about to. The network is open only
	// while there are none.
	const holds = new Set();
	const reopened = writable(0);
	let tools = 0;
	let number = null;
	let turn = 0;
	// What the native side holds: null before it was told, or when that failed.
	let held = null;
	let last = Promise.resolve();

	const wanted = () => ({ closed: holds.size > 0, origins: [...origins] });
	const same = (a, b) => a && a.closed === b.closed && (!a.closed || a.origins.length === b.origins.length);

	// Tells the native side what is wanted, one message at a time. Each is
	// made when its turn comes, so none says what no longer holds.
	function tell() {
		const now = last
			.catch(() => {})
			.then(async () => {
				const send = await limit;
				if (!send || same(held, wanted())) return;
				if (held?.closed && !holds.size) await settle();
				const next = wanted();
				if (same(held, next)) return;
				const opens = held?.closed && !next.closed;
				held = null;
				number ??= page();
				await send({ ...next, page: number, turn: ++turn });
				held = next;
				if (opens) reopened.update((n) => n + 1);
			});
		last = now;
		now.catch(() => {});
		return now;
	}

	return {
		/** How often the network opened again after it was closed. */
		reopened: { subscribe: reopened.subscribe },

		/** Whether an interface keeps it closed. */
		isClosed: () => holds.size > 0,

		/** Resolves once the page may call the service at `url`. */
		async reach(url) {
			const origin = originOf(url);
			if (!origins.has(origin)) {
				origins.add(origin);
				tell();
			}
			// A call that can't get through says so itself.
			await last.catch(() => {});
		},

		/**
		 * Closes the network for an interface. It may run once this resolves,
		 * to what to call when nothing of it is left. Throws when the network
		 * can't be closed (`network_open`, with why as its message), or for a
		 * tool (`network_in_use`).
		 * `stop()` takes the interface away and resolves once it is gone.
		 */
		async hold(stop) {
			if (!(await limit)) {
				const why = await blocked();
				if (why) throw notClosed(why);
				return () => {};
			}
			if (tools) throw inUse();
			const hold = { stop, running: false, stopped: false };
			holds.add(hold);
			try {
				await tell();
			} catch (err) {
				holds.delete(hold);
				tell().catch(() => {});
				throw notClosed(err.message);
			}
			if (hold.stopped) throw inUse();
			hold.running = true;
			return () => {
				if (holds.delete(hold)) tell().catch((err) => console.error("Opening the web view's network failed:", err));
			};
		},

		/**
		 * Opens the network for a tool on screen: it stops every interface,
		 * and none can start until `done()`. `ready` resolves once the
		 * network is open, or can't be.
		 */
		use() {
			tools += 1;
			let over = false;
			const open = async () => {
				if (!(await limit)) return;
				await Promise.all(
					[...holds].map(async (hold) => {
						if (hold.stopped) return hold.gone;
						hold.stopped = true;
						hold.gone = hold.running ? Promise.resolve(hold.stop()) : Promise.resolve();
						await hold.gone;
						holds.delete(hold);
					}),
				);
				await tell();
			};
			return {
				ready: open().catch((err) => console.error("Opening the web view's network failed:", err)),
				done() {
					if (over) return;
					over = true;
					tools -= 1;
				},
			};
		},
	};
}
