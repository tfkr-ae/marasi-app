import { test } from "node:test";
import assert from "node:assert/strict";
import { createWebViewNetwork } from "./webViewNetwork.js";

const turns = async () => {
  for (let i = 0; i < 20; i++) await new Promise(setImmediate);
};

// A web view with its native side. `slow` holds each answer until `answer()`,
// `failing` refuses to close. `running` are the interfaces whose HTML runs: a
// tell that opens the network over one of them is the leak.
function setup({ slow = false, failing = false, mobile = true } = {}) {
  const view = { told: [], running: new Set(), waiting: [], slow, failing, settled: 0, leaks: 0 };
  view.closed = () => view.told.at(-1)?.closed ?? false;
  view.check = () => {
    if (view.running.size && !view.closed()) view.leaks++;
  };
  const limit = async (state) => {
    if (view.slow) await new Promise((resolve) => view.waiting.push(resolve));
    if (view.failing && state.closed) throw new Error("Needs iOS 17 or later");
    view.told.push(state);
    view.check();
  };
  view.answer = async () => {
    await turns();
    while (view.waiting.length) {
      view.waiting.shift()();
      await turns();
    }
  };
  const network = createWebViewNetwork({ limit: Promise.resolve(mobile ? limit : null), settle: async () => view.settled++, page: () => 5 });
  // An interface as InterfacePage runs one.
  view.start = async (name) => {
    const release = await network.hold(async () => {
      await turns();
      view.running.delete(name);
    });
    view.running.add(name);
    view.check();
    return async () => {
      view.running.delete(name);
      release();
    };
  };
  return { view, network };
}

test("the network is closed to all but the services while an interface runs, and open again after the last", async () => {
  const { view, network } = setup();
  await network.reach("http://100.64.0.1:9000/dashboard?x=1");
  await network.reach("http://100.64.0.1:9000/events");
  await network.reach("https://marasi.example/");
  assert.deepEqual(view.told.map(({ closed }) => closed), [false], "a page that starts afresh opens what the last one closed");

  const stopA = await view.start("a");
  const { closed, origins } = view.told.at(-1);
  assert.deepEqual({ closed, origins }, { closed: true, origins: ["http://100.64.0.1:9000", "https://marasi.example:443"] });
  const stopB = await view.start("b");
  await stopA();
  await turns();
  assert.equal(view.told.length, 2, "one still runs");
  await stopB();
  await turns();
  assert.equal(view.closed(), false);
  assert.equal(view.settled, 1, "what a frame had asked for came first");
  assert.equal(view.leaks, 0);
});

test("a tool stops every interface before the network opens for it, and none starts while it shows", async () => {
  const { view, network } = setup();
  await view.start("a");
  await view.start("b");
  const use = network.use();
  assert.equal(view.closed(), true);
  await use.ready;
  assert.deepEqual([view.running.size, view.closed(), view.leaks], [0, false, 0]);

  await assert.rejects(view.start("in the background"), { code: "network_in_use" });
  assert.equal(view.closed(), false);
  use.done();
  await view.start("a");
  assert.deepEqual([view.closed(), view.leaks], [true, 0]);
});

test("an interface that still waits for the native side when a tool opens never runs", async () => {
  const { view, network } = setup({ slow: true });
  const starting = view.start("a").then(() => "ran", (err) => err.code);
  await turns();
  const use = network.use();
  await view.answer();
  await use.ready;
  assert.equal(await starting, "network_in_use");
  assert.deepEqual([view.running.size, view.closed(), view.leaks], [0, false, 0]);
});

test("switching back to an interface before the network has opened leaves it closed", async () => {
  const { view, network } = setup({ slow: true });
  const first = view.start("a");
  await view.answer();
  await first;
  const use = network.use();
  use.done();
  const again = view.start("a, again");
  await view.answer();
  await again;
  await turns();
  assert.deepEqual([view.running.size, view.closed(), view.leaks], [1, true, 0]);
});

test("however fast it switches, no interface runs with the network open", async () => {
  // A fixed sequence, so a failure repeats.
  let seed = 7;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const { view, network } = setup({ slow: true });
  const open = new Set();
  let use = null;
  for (let i = 0; i < 300; i++) {
    const what = next(5);
    if (what === 0) view.start(`i${i}`).then((stop) => open.add(stop), () => {});
    if (what === 1) for (const stop of open) open.delete(stop), stop();
    if (what === 2) use ??= network.use();
    if (what === 3) use = use?.done() ?? null;
    if (what === 4) view.waiting.splice(0).forEach((answer) => answer());
    if (next(2)) await turns();
  }
  await view.answer();
  assert.equal(view.leaks, 0);
  assert.equal(view.closed(), view.running.size > 0);
});

test("each message says which page and turn it is, so a late one can be told", async () => {
  const { view, network } = setup();
  await network.reach("http://box:9000/");
  await view.start("a");
  assert.deepEqual(view.told.map(({ page, turn }) => [page, turn]), [[5, 1], [5, 2]]);
});

test("once closed, a call to another service waits until its address is let through", async () => {
  const { view, network } = setup();
  await view.start("a");
  view.slow = true;
  let sent = false;
  const calls = Promise.all([network.reach("http://box:9000/a"), network.reach("http://box:9000/b")]).then(() => (sent = true));
  await turns();
  assert.equal(sent, false);
  await view.answer();
  await calls;
  assert.deepEqual(view.told.at(-1).origins, ["http://box:9000"]);
});

test("a web view that can't be closed runs no interface, and its calls and tools still work", async () => {
  const { view, network } = setup({ failing: true });
  await network.reach("http://box:9000/");
  await assert.rejects(view.start("a"), /Needs iOS 17/);
  await assert.rejects(view.start("a"), /Needs iOS 17/);
  await network.reach("http://other:9000/");
  await network.use().ready;
});

test("a desktop's web view is left alone, and a tool stops nothing", async () => {
  const { view, network } = setup({ mobile: false });
  await network.reach("http://box:9000/");
  await view.start("a");
  await network.use().ready;
  await view.start("b");
  assert.deepEqual([view.told.length, view.running.size], [0, 2]);
});

test("on a desktop that couldn't turn early connections off, an interface doesn't run and says why", async () => {
  const network = createWebViewNetwork({ limit: Promise.resolve(null), blocked: async () => "Needs macOS 13.3 or later" });
  await assert.rejects(network.hold(async () => {}), { code: "network_open", message: "Needs macOS 13.3 or later" });
});

test("reopened counts each time the network opens after it was closed", async () => {
  const { view, network } = setup();
  const seen = [];
  network.reopened.subscribe((n) => seen.push(n));
  await network.reach("http://box:9000/");
  const stop = await view.start("a");
  await stop();
  await turns();
  assert.deepEqual(seen, [0, 1]);
});
