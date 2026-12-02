// The listener modal's interfaces: the service host's addresses plus all
// interfaces, and which one starts selected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { listenerEndpoint, listenerOptions, listenerStart, startingInterface } from "./listenerInterfaces.js";

test("the modal lists the service host's addresses, all interfaces, then loopback", async () => {
  const calls = [];
  const client = {
    get: async (path) => (
      calls.push(path),
      {
        items: [
          { address: "10.0.0.5", family: "ipv4", interface: "eth0" },
          { address: "127.0.0.1", family: "ipv4", interface: "lo" },
          { address: "fd00::5", family: "ipv6", interface: "eth0" },
        ],
      }
    ),
  };
  assert.deepEqual(await listenerOptions(client), [
    { address: "10.0.0.5", label: "10.0.0.5 · eth0" },
    { address: "fd00::5", label: "fd00::5 · eth0" },
    { address: "0.0.0.0", label: "0.0.0.0 · all interfaces" },
    { address: "127.0.0.1", label: "127.0.0.1 · lo" },
  ]);
  assert.deepEqual(calls, ["/listener/interfaces"]);
});

test("the modal offers all interfaces when the service lists none", async () => {
  const client = { get: async () => ({}) };
  assert.deepEqual(await listenerOptions(client), [{ address: "0.0.0.0", label: "0.0.0.0 · all interfaces" }]);
});

test("the running listener's address starts selected, else the first", () => {
  const list = [
    { address: "10.0.0.5", label: "10.0.0.5 · eth0" },
    { address: "0.0.0.0", label: "0.0.0.0 · all interfaces" },
    { address: "127.0.0.1", label: "127.0.0.1 · lo" },
  ];
  assert.equal(startingInterface(list, "127.0.0.1"), 2);
  assert.equal(startingInterface(list, "192.168.1.9"), 0);
  assert.equal(startingInterface(list, ""), 0);
});

test("a listener on all interfaces starts with all interfaces selected", () => {
  const list = [
    { address: "10.0.0.5", label: "10.0.0.5 · eth0" },
    { address: "0.0.0.0", label: "0.0.0.0 · all interfaces" },
  ];
  // The service reports a listener on 0.0.0.0 as [::]:port, which toListener reads as "::".
  assert.equal(startingInterface(list, "::"), 1);
  assert.equal(startingInterface(list, "[::]"), 1);
  assert.equal(startingInterface(list, "0.0.0.0"), 1);
});

test("a listener that is off starts from the last active listener, else the app's default listener", () => {
  const config = { DefaultAddress: "0.0.0.0", DefaultPort: "9090" };
  assert.deepEqual(listenerStart({ status: false, address: "", port: "" }, config), { address: "0.0.0.0", port: "9090" });
  assert.deepEqual(listenerStart({ status: false, address: "", port: "" }, {}), { address: "127.0.0.1", port: "8080" });
  assert.deepEqual(
    listenerStart({ status: false, address: "", port: "" }, config, { address: "127.0.0.1", port: "52062" }),
    { address: "127.0.0.1", port: "52062" },
  );
  assert.deepEqual(
    listenerStart({ status: true, address: "127.0.0.1", port: "52062" }, config, { address: "0.0.0.0", port: "7777" }),
    { address: "127.0.0.1", port: "52062" },
  );
});

test("a running listener reads as host:port, an IPv6 host in brackets", () => {
  assert.equal(listenerEndpoint({ address: "127.0.0.1", port: "8080" }), "127.0.0.1:8080");
  assert.equal(listenerEndpoint({ address: "::", port: "8080" }), "[::]:8080");
  assert.equal(listenerEndpoint({ address: "fd00::5", port: "8080" }), "[fd00::5]:8080");
});
