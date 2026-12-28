// The Android app's pairing QR scanner: a full-screen camera view the app
// opens (scanQr in lib/androidNative.js), which answers with a
// "marasi-qr" window event. Resolves to the code's text, or null when the
// researcher backed out; rejects when the app has no scanner.
import { androidNative } from "../androidNative.js";

export function scanOnAndroid(native = androidNative, win = globalThis.window) {
	return new Promise((resolve, reject) => {
		if (!native) {
			reject(new Error("no-camera"));
			return;
		}
		const answer = (event) => {
			win.removeEventListener("marasi-qr", answer);
			const detail = event.detail ?? {};
			resolve(detail.cancelled ? null : (detail.text ?? null));
		};
		win.addEventListener("marasi-qr", answer);
		try {
			native.scanQr();
		} catch (err) {
			win.removeEventListener("marasi-qr", answer);
			reject(err);
		}
	});
}
