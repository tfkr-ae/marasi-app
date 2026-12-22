// Prettifies a raw HTTP message's body off the UI thread; the head stays as it is.
import { prettify } from "./formatter.js";

self.onmessage = ({ data: { text, format } }) => {
	const started = performance.now();
	const bodyAt = text.indexOf("\r\n\r\n") + 4;
	const pretty = text.slice(0, bodyAt) + prettify(text.slice(bodyAt), format);
	const formatMs = performance.now() - started;
	self.postMessage({ text: pretty, formatMs });
};
