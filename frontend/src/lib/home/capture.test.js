import { test } from "node:test";
import assert from "node:assert/strict";
import { captureChecklist, proxyAddress } from "./capture.js";

const local = { kind: "local" };
const remote = { kind: "remote", url: "http://10.0.0.5:9000" };
const on = (address, port = "8080") => ({ status: true, address, port });
const off = { status: false, address: "", port: "" };
const empty = { dashboard: { requests: 0 }, listener: on("127.0.0.1"), listenerRead: true, connection: local };

test("an empty project shows the checklist with the proxy's address", () => {
  assert.deepEqual(captureChecklist(empty), {
    listening: true,
    proxy: "127.0.0.1:8080",
    remoteOnly: false,
    captured: false,
  });
});

test("a project with a pair shows its figures", () => {
  assert.equal(captureChecklist({ ...empty, dashboard: { requests: 1 } }), null);
});

test("the checklist waits for the counts and the listener to be read", () => {
  assert.equal(captureChecklist({ ...empty, dashboard: null }), null);
  assert.equal(captureChecklist({ ...empty, listenerRead: false }), null);
});

test("held after the first pair, the checklist says it was captured", () => {
  assert.equal(captureChecklist({ ...empty, dashboard: { requests: 1 } }, { holding: true }).captured, true);
});

test("with the listener off there is no address to use", () => {
  const checklist = captureChecklist({ ...empty, listener: off });
  assert.equal(checklist.listening, false);
  assert.equal(checklist.proxy, null);
});

test("a listener on every interface reads as an address a client can use", () => {
  for (const address of ["0.0.0.0", "::", ""]) {
    assert.equal(proxyAddress(on(address), local), "127.0.0.1:8080");
    assert.equal(proxyAddress(on(address), remote), "10.0.0.5:8080");
  }
  assert.equal(proxyAddress(on("::"), { kind: "remote", url: "http://[fd00::5]:9000" }), "[fd00::5]:8080");
  assert.equal(proxyAddress(on("192.168.1.4"), remote), "192.168.1.4:8080");
});

test("a remote's loopback listener is marked as its own machine's only", () => {
  assert.equal(captureChecklist({ ...empty, connection: remote }).remoteOnly, true);
  assert.equal(captureChecklist({ ...empty, connection: remote, listener: on("0.0.0.0") }).remoteOnly, false);
});
