// Prettifies one text at a time off the UI thread; client.js starts it.
import { HEADS, JOBS, wouldChange } from "./jobs.js";

// `from` is where the body starts and `job` what to do to it. Answers null
// when the text stays as it is, which saves sending a copy back. With `ask`
// it only answers whether the job would change the text. A job that
// fails ends as an error event in client.js.
self.onmessage = ({ data: { text, from, format, job, ask } }) => {
  const body = text.slice(from);
  if (ask) return self.postMessage(wouldChange(job, body, format));
  const changed = JOBS[job](body, format);
  if (changed === body) return self.postMessage(null);
  const head = text.slice(0, from);
  self.postMessage((HEADS[job]?.(head, body, changed) ?? head) + changed);
};
