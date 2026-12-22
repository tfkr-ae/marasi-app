// Asks a web worker to prettify a text, so the UI thread stays free.
import { messageBody } from "../httpHighlight.js";
import { canPrettify } from "./formatters.js";
import { wouldChange } from "./jobs.js";

// Workers kept for the next text: a pair's request and response at once.
const KEPT = 2;

const spawnWorker = () => new Worker(new URL("./worker.js", import.meta.url), { type: "module" });

/** Makes a `prettify` with its own workers; `spawn` starts one. The app shares the one below. */
export function createPrettifier(spawn = spawnWorker) {
  const idle = [];
  const keep = (worker) => {
    if (idle.length >= KEPT) return worker.terminate();
    idle.push(worker);
    worker.onerror = () => idle.splice(idle.indexOf(worker), 1);
  };

  return async function prettify(text, { from = 0, format, signal, job = "prettify", ask = false } = {}) {
    signal?.throwIfAborted();
    const body = format === undefined ? messageBody(text) : { from, format };
    if (!canPrettify(body.format)) return ask ? false : text;

    const worker = idle.pop() ?? spawn();
    return new Promise((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener("abort", cancel);
        worker.onmessage = worker.onerror = null;
      };
      // A running scan can't be interrupted, so its worker ends with it, and
      // another starts for the text that comes next.
      const cancel = () => {
        done();
        worker.terminate();
        if (!idle.length) keep(spawn());
        reject(signal.reason);
      };
      signal?.addEventListener("abort", cancel);
      worker.onmessage = ({ data }) => {
        done();
        keep(worker);
        resolve(data ?? (ask ? false : text));
      };
      worker.onerror = (event) => {
        done();
        worker.terminate();
        event.preventDefault?.();
        reject(new Error(`Prettify's worker failed: ${event.message}`));
      };
      worker.postMessage({ text, ...body, job, ask });
    });
  };
}

/**
 * `text` with its body prettified, or `text` itself when there is nothing to
 * prettify. Rejects when the formatter or its worker fails, or would change
 * more than whitespace: the caller then shows or keeps the raw text. `text`
 * is an HTTP message, whose head stays as it is, unless `format` names its
 * body's format (as `resolveBodyFormat` does, null included) and `from` where
 * the body starts (0, a bare body, by default).
 * Aborting `signal` ends the scan and rejects with the signal's reason.
 */
export const prettify = createPrettifier();

/**
 * `prettify` for a text that will be sent (`prettifyToSend` in formatters.js).
 * It also keeps a right Content-Length right (contentLength.js), as `compact` does.
 */
export const prettifyToSend = (text, options) => prettify(text, { ...options, job: "prettifyToSend" });

/** Puts a JSON body on one line again (`compact` in formatters.js), given as to `prettify`. */
export const compact = (text, options) => prettify(text, { ...options, job: "compact" });

/** `prettifyToSend` and `compact` for an Armory template's body (template.js), given with `templateBody`'s `from` and `format`. */
export const prettifyTemplate = (text, options) => prettify(text, { ...options, job: "prettifyTemplate" });
export const compactTemplate = (text, options) => prettify(text, { ...options, job: "compactTemplate" });

// Whether a job would change a text's body, given with its `from` and
// `format`: `now`, here, for a short one, and `later`, in a worker.
const offerOf = (job) => ({
  now: (text, { from, format }) => wouldChange(job, text.slice(from), format),
  later: (text, options) => prettify(text, { ...options, job, ask: true }),
});

/** Whether to offer `prettifyToSend`, and `prettifyTemplate`, for a text (createEditableText's `offer`). */
export const sendOffer = offerOf("prettifyToSend");
export const templateOffer = offerOf("prettifyTemplate");
