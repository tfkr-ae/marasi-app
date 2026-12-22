// Prettifies one text at a time off the UI thread; client.js starts it.
import { withContentLength } from "./contentLength.js";
import { JOBS } from "./formatters.js";

// `from` is where the body starts and `job` what to do to it. Every job but
// "prettify", which only shows, is for a text that will be sent, whose
// Content-Length follows. Answers null when the text stays as it is, which
// saves sending a copy back.
self.onmessage = ({ data: { text, from, format, job } }) => {
  const body = text.slice(from);
  const changed = JOBS[job](body, format);
  if (changed === body) return self.postMessage(null);
  const head = text.slice(0, from);
  self.postMessage((job === "prettify" ? head : withContentLength(head, body, changed)) + changed);
};
