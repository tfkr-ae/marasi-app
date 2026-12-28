// The tool on screen that needs the network, on iOS and Android: Interactsh
// or CyberChef. The store holds it once the network is open for it, else null,
// and the layout shows the tool only then. On a desktop the network is always
// open (service/webViewNetwork.js).
import { writable } from "svelte/store";

export function createNetworkTool(network) {
	const open = writable(null);
	let now = null;
	let use = null;
	return {
		subscribe: open.subscribe,
		/** `tool` is on screen now, null for neither. */
		show(tool) {
			if (tool === now) return;
			now = tool;
			open.set(null);
			const before = use;
			use = tool && network.use();
			before?.done();
			const mine = use;
			mine?.ready.then(() => use === mine && open.set(tool));
		},
	};
}
