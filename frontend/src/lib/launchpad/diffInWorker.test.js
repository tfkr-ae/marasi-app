import { test } from "node:test";
import assert from "node:assert/strict";
import { threadWorker } from "../prettify/testWorker.js";
import { diffInWorker } from "./diffInWorker.js";

const workers = [];
const spawn = () => {
  const worker = threadWorker(new URL("./diffWorker.js", import.meta.url));
  workers.push(worker);
  return worker;
};

test("the changes point into the texts with one character for each line break", async () => {
  const { changes, precise } = await diffInWorker("HTTP/1.1 200 OK\r\nA: 1\r\n\r\nx", "HTTP/1.1 200 OK\r\nA: 2\r\n\r\nx", { spawn });
  assert.deepEqual(changes, [{ fromA: 19, toA: 20, fromB: 19, toB: 20 }]);
  assert.equal(precise, true);
  await workers.pop().exited;
});

test("aborting ends the worker", async () => {
  const controller = new AbortController();
  const diff = diffInWorker("a", "b", { spawn, signal: controller.signal });
  controller.abort(new Error("moved on"));
  await assert.rejects(diff, /moved on/);
  await workers.pop().exited;
});
