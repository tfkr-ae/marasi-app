// Asks a web worker for Compare's diff, so the UI thread stays free.

const spawnWorker = () => new Worker(new URL("./diffWorker.js", import.meta.url), { type: "module" });

/**
 * lineDiff's result for two texts, whose positions are those of a CodeMirror
 * document (every line break counts as one). Each call has its own worker,
 * which aborting `signal` ends.
 */
export function diffInWorker(a, b, { signal, spawn = spawnWorker } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = spawn();
    const done = (settle, value) => {
      signal?.removeEventListener("abort", cancel);
      worker.terminate();
      settle(value);
    };
    const cancel = () => done(reject, signal.reason);
    signal?.addEventListener("abort", cancel);
    worker.onmessage = ({ data }) => done(resolve, data);
    worker.onerror = (event) => done(reject, new Error(event.message));
    worker.postMessage({ a, b });
  });
}
