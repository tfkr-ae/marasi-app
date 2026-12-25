// Test helper: the real worker.js in a Node worker thread, with a web
// Worker's interface.
import { Worker } from "node:worker_threads";
import { createPrettifier } from "./client.js";

const boot = (script) => `
  const { parentPort } = require("node:worker_threads");
  globalThis.self = globalThis;
  self.postMessage = (data) => parentPort.postMessage(data);
  import(${JSON.stringify(String(script))}).then(() => parentPort.on("message", (data) => self.onmessage({ data })));
`;

/** Starts `script` in a thread. `exited` resolves once it has ended. */
export function threadWorker(script = new URL("./worker.js", import.meta.url)) {
  const thread = new Worker(boot(script), { eval: true });
  const worker = {
    onmessage: null,
    onerror: null,
    postMessage: (data) => thread.postMessage(data),
    terminate: () => void thread.terminate(),
    exited: new Promise((resolve) => thread.once("exit", resolve)),
  };
  thread.on("message", (data) => worker.onmessage?.({ data }));
  thread.on("error", (error) => worker.onerror?.({ message: error.message }));
  return worker;
}

/** A prettifier on real worker threads that end with the test `t`. */
export function setupPrettifier(t, spawn = () => threadWorker()) {
  const workers = [];
  const prettify = createPrettifier(() => {
    const worker = spawn();
    workers.push(worker);
    return worker;
  });
  t.after(() => workers.forEach((worker) => worker.terminate()));
  return { prettify, workers };
}
