// Prettifies one text at a time off the UI thread; client.js starts it.
import { withContentLength } from "./contentLength.js";
import { JOBS } from "./jobs.js";

// `from` is where the body starts and `job` what to do to it. The
// Content-Length of a text that will be sent follows its body, but not a
// template's, whose length depends on the payload. Answers null when the text
// stays as it is, which saves sending a copy back.
const SETS_LENGTH = new Set(["prettifyToSend", "compact"]);

self.onmessage = ({ data: { text, from, format, job } }) => {
  const body = text.slice(from);
  const changed = JOBS[job](body, format);
  if (changed === body) return self.postMessage(null);
  const head = text.slice(0, from);
  self.postMessage((SETS_LENGTH.has(job) ? withContentLength(head, body, changed) : head) + changed);
};
