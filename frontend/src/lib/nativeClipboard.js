// The app's windows deny web content the clipboard (deniedPermissions in
// window_seam_wails.go), so that a frame can't read it. On Windows that also
// stops the app's own page, where Vim's "+p and Excalidraw's Paste call
// navigator.clipboard.readText(). There it asks Go instead, which a frame
// can't. Pasting with the keyboard needs no permission.
import { clipboardText, platformOS } from "./runtime.js";

/** Makes `clipboard.readText()` read through `readNative` when `os()` is Windows. */
export async function readClipboardThroughGo(clipboard, os = platformOS, readNative = clipboardText) {
	const name = await os().catch(() => "");
	if (clipboard && name === "windows") clipboard.readText = () => readNative();
}
