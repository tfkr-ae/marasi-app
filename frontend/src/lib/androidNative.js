// The page's way to the Android app: `marasiNative`, the message listener
// the app adds for https://wails.localhost (WailsMessageListener.java). It
// answers the main frame only, so no frame in the page reaches native code.
//
// A message is lines: its kind, then what the kind takes.
//   call\n<id>\n<payload>   a Wails runtime call, answered {id, response}
//   message\n<text>         a Wails window message
//   limitNetwork\n<id>\n<limit>  what the web view may reach, answered the same way
//                           (service/webViewNetwork.js)
//   scanQr                  opens the QR scanner (connection/androidScan.js)
//   setLightBars\n<bool>    dark status and navigation bar icons, or light
//
// Wails' own Android transport needs the object addJavascriptInterface
// exposes, which every frame would get too. lib/runtime.js hands Wails this
// one instead.

/** The calls over the listener's `port`, or null outside the Android app. */
export function connectAndroid(port) {
	if (!port) return null;
	const pending = new Map();
	let lastId = 0;
	port.onmessage = (event) => {
		const { id, response } = JSON.parse(event.data);
		const call = pending.get(id);
		if (!call) return;
		pending.delete(id);
		if (response.ok) call.resolve("text" in response ? response.text : response.data);
		else call.reject(new Error(response.error ?? "The Android app didn't say what failed"));
	};
	// Sends `rest` under an id, and settles with what comes back for it.
	const ask = (kind, rest) =>
		new Promise((resolve, reject) => {
			const id = String(++lastId);
			port.postMessage(`${kind}\n${id}\n${rest}`);
			pending.set(id, { resolve, reject });
		});
	return {
		/** A Wails RuntimeTransport for the runtime's `clientId`. */
		transport: (clientId) => ({
			call: (object, method, windowName, args) =>
				ask("call", JSON.stringify({ object, method, windowName, args: args ?? null, clientId })),
		}),
		send: (text) => port.postMessage(`message\n${text}`),
		limitNetwork: (limit) => ask("limitNetwork", JSON.stringify(limit)),
		scanQr: () => port.postMessage("scanQr"),
		setLightBars: (light) => port.postMessage(`setLightBars\n${light}`),
	};
}

/** The Android app, or null on every other platform. */
export const androidNative = connectAndroid(globalThis.window?.marasiNative);
