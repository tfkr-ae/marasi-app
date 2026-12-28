// The app's one door to the Wails runtime for everything that isn't a
// binding: events, the window title, reading the clipboard and opening links in
// the browser. Other files import from here, never from the runtime itself. The
// root layout imports it, which also makes binding errors read as their message.
//
// A subscriber's callback receives the event's payload. `on` returns a
// function that removes that one listener, and `off` removes every listener
// for a name.
import * as wails from "@wailsio/runtime";
import { androidNative } from "./androidNative.js";

// On Android the runtime's calls go through the app's message listener. The
// runtime said it was ready while loading, before it had a way to the app,
// so that is said again here; Go holds its events until it hears it.
if (androidNative) {
	wails.setTransport(androidNative.transport(wails.clientId));
	androidNative.send("wails:runtime:ready");
}

// createRuntime builds the calls over a runtime that `getRuntime` returns when
// a call is made. That is the `@wailsio/runtime` module; tests pass a fake.
// Wails hands a listener a `{name, data}` event, and `data` is the payload Go
// emitted: the value itself, or null when it sent none.
export function createRuntime(getRuntime) {
	const payload = (callback) => (event) => callback(event.data);
	return {
		on: (name, callback) => getRuntime().Events.On(name, payload(callback)),
		off: (name) => getRuntime().Events.Off(name),
		setWindowTitle: (title) => getRuntime().Window.SetTitle(title),
		clipboardText: () => getRuntime().Clipboard.Text(),
		openURL: (url) => getRuntime().Browser.OpenURL(url),
		// Resolves to Go's OS (runtime.GOOS: "ios", "android", "darwin"…),
		// for platform.js. It asks Go: Wails gives iOS pages no
		// window._wails.environment, so System.IsIOS() is always false there.
		platformOS: () => getRuntime().System.Environment().then((env) => env?.OS ?? ""),
	};
}

export const { on, off, setWindowTitle, clipboardText, openURL, platformOS } = createRuntime(() => wails);

// Make RuntimeError read as its message alone. A failed binding call rejects
// with a RuntimeError whose message is the Go error's text, and the UI shows
// errors with String() and template strings, which would put "RuntimeError: "
// in front of it.
wails.Call.RuntimeError.prototype.toString = function () {
	return this.message;
};
