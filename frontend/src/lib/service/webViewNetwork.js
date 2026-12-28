// Which addresses the web view may reach on iOS and Android. A frame's policy
// doesn't stop a connection made ahead of time (<link rel="preconnect">), and
// only a web view's proxy does, for the app's own page as well. So before an
// interface runs, the web view is closed to all but the Marasi services this
// page has called (docs/agents/maps/marasi-service.md).

/** `url`'s scheme, host and port, with the port always there. */
function originOf(url) {
	const { protocol, hostname, port } = new URL(url);
	return `${protocol}//${hostname}:${port || (protocol === "https:" ? 443 : 80)}`;
}

/**
 * `limit({closed, origins})` tells the app's native side, and resolves once it
 * holds. The native side keeps the last one when a page loads again.
 */
export function createWebViewNetwork(limit) {
	const origins = new Set();
	let closed = false;
	let told = null;

	// One at a time, so an older list never lands last.
	const tell = () => {
		const before = told?.catch(() => {}) ?? Promise.resolve();
		told = before.then(() => limit({ closed, origins: [...origins] }));
		told.catch(() => {});
	};

	return {
		/** Resolves once the page may call the service at `url`. */
		async reach(url) {
			const origin = originOf(url);
			if (!origins.has(origin)) {
				origins.add(origin);
				// While it is open, only a page's first call has something to
				// say: what an earlier page closed is open again.
				if (closed || !told) tell();
			}
			// A call that can't get through says so itself.
			await told.catch(() => {});
		},
		/** Closes the web view to every other address, or throws. */
		async close() {
			if (!closed) {
				closed = true;
				tell();
			}
			try {
				await told;
			} catch (err) {
				closed = false;
				throw err;
			}
		},
	};
}
