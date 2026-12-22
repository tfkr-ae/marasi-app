// Prettifies one text at a time off the UI thread; client.js starts it.
import { prettify } from "./formatters.js";

// `from` is where the body starts. Answers null when the text stays as it is,
// which saves sending a copy back.
self.onmessage = ({ data: { text, from, format } }) => {
  const body = text.slice(from);
  const pretty = prettify(body, format);
  self.postMessage(pretty === body ? null : text.slice(0, from) + pretty);
};
