// Prettifies one text at a time off the UI thread; client.js starts it.
import { JOBS } from "./formatters.js";

// `from` is where the body starts and `job` what to do to it. Answers null when the text stays as it is,
// which saves sending a copy back.
self.onmessage = ({ data: { text, from, format, job } }) => {
  const body = text.slice(from);
  const changed = JOBS[job](body, format);
  self.postMessage(changed === body ? null : text.slice(0, from) + changed);
};
