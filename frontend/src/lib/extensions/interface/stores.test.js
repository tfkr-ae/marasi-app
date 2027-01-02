// marasi.store through the SDK and the bridge (parts/stores.js), with what
// keeps the persisted ones (stores/createInterfaceStores.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { derived, get } from "svelte/store";
import { timed } from "../../testTime.js";
import { ID, openInterface } from "./testKit.js";

const OWN = `/documents/rig/${ID}`;
const IDS = [1, 2, 3, 4].map((n) => `01980000-0000-7000-8000-00000000000${n}`);
const LIMIT = 200;

/**
 * Marasi's Documents, for the clients in `clients`: each write tells them all.
 * `docs` is what is saved, by id, and `writes` each one tried, as
 * `[method, body]`. `down` refuses everything, and
 * `slow` is how long a PUT takes.
 */
function documents() {
  const docs = new Map();
  const clients = [];
  const writes = [];
  let made = 0;
  const marasi = { docs, clients, writes, down: false, slow: 0, before: null };
  const meta = ({ body, ...doc }) => doc;
  const tell = (event, doc) => clients.forEach((kit) => kit.service.emit(`document.${event}`, { ...meta(doc), owner_type: "rig", owner_id: ID }));
  const missing = { status: 404, body: { error: "not_found", message: "Not found" } };
  const tooLarge = { status: 413, body: { error: "document_too_large", message: "document body exceeds maximum size" } };
  const answer = (run) => async (...args) => {
    if (marasi.down) return { status: 503, body: { error: "unreachable", message: "Down" } };
    return structuredClone(await run(...args));
  };
  marasi.put = (id, body) => {
    const doc = { ...docs.get(id), body, revision: docs.get(id).revision + 1 };
    docs.set(id, doc);
    tell("updated", doc);
    return doc;
  };
  marasi.create = ({ kind, name, body }) => {
    const doc = { id: IDS[made++], kind, name, body, revision: 1 };
    docs.set(doc.id, doc);
    tell("created", doc);
    return doc;
  };
  marasi.remove = (id) => {
    const doc = docs.get(id);
    docs.delete(id);
    tell("deleted", { id, kind: doc.kind });
    return { id };
  };
  marasi.routes = {
    // One to a page, so what is on a later one has to be found too.
    [`GET ${OWN}`]: answer(({ kind, cursor }) => {
      const items = [...docs.values()].filter((doc) => doc.kind === kind).reverse();
      const at = Number(cursor ?? 0);
      return { items: items.slice(at, at + 1).map(meta), next_cursor: at + 1 < items.length ? String(at + 1) : null };
    }),
    [`POST ${OWN}`]: answer((_, input) => {
      writes.push(["POST", input.body]);
      if (JSON.stringify(input.body).length > LIMIT) return tooLarge;
      marasi.before?.();
      return marasi.create(input);
    }),
    ...Object.fromEntries(
      IDS.flatMap((id) => [
        [`GET ${OWN}/${id}`, answer(() => docs.get(id) ?? missing)],
        [`PUT ${OWN}/${id}`, answer(async (_, { body }) => {
          await wait(marasi.slow);
          writes.push(["PUT", body]);
          if (!docs.has(id)) return missing;
          return JSON.stringify(body).length > LIMIT ? tooLarge : marasi.put(id, body);
        })],
        [`DELETE ${OWN}/${id}`, answer(() => (writes.push(["DELETE", id]), docs.has(id) ? marasi.remove(id) : missing))],
      ]),
    ),
  };
  marasi.open = async () => {
    const kit = await openInterface({ routes: marasi.routes });
    clients.push(kit);
    return kit;
  };
  marasi.values = () => [...docs.values()].map(({ name, body }) => [name, body]);
  return marasi;
}

/** On mock time, with a fake Marasi whose clients close at the end. */
const saved = (name, run) =>
  timed(name, async () => {
    const marasi = documents();
    try {
      await run(marasi);
    } finally {
      for (const kit of marasi.clients) kit.close();
      // Their timers are this test's: a closed bridge may still wait a second.
      await wait(1100);
    }
  });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("a store is Svelte's, and without persist it sends nothing", async (t) => {
  const kit = await openInterface();
  t.after(kit.close);
  await kit.marasi.ready();
  const sent = kit.client.calls.length;
  const count = kit.marasi.store("count", 1);
  const seen = [];
  const stop = count.subscribe((value) => seen.push(value));
  count.set(2);
  count.set(2);
  count.update((n) => n + 1);
  assert.equal(get(derived(count, (n) => n * 10)), 30);
  stop();
  count.set(4);
  assert.deepEqual(seen, [1, 2, 3]);
  await count.ready;
  assert.equal(get(count.error), null);
  assert.equal(kit.marasi.store("count", 9), count, "a name is one store");
  assert.throws(() => kit.marasi.store("count", 1, { persist: true }), /count/);
  assert.throws(() => kit.marasi.store("", 1), TypeError);
  await kit.marasi.log("in order");
  assert.equal(kit.client.calls.length, sent);
});

saved("a persisted store starts with its initial value, and is saved once it changes", async (marasi) => {
  const { marasi: sdk } = await marasi.open();
  const view = sdk.store("view", new Proxy({ tab: "a" }, {}), { persist: true });
  assert.deepEqual(get(view), { tab: "a" });
  await view.ready;
  await wait(400);
  assert.deepEqual(marasi.writes, []);
  view.set(new Proxy({ tab: "b", tags: new Proxy(["one"], {}) }, {}));
  assert.deepEqual(get(view), { tab: "b", tags: ["one"] });
  await wait(20);
  assert.deepEqual([...marasi.docs.values()].map(({ kind, name, body }) => ({ kind, name, body })), [{ kind: "marasi.store", name: "view", body: { tab: "b", tags: ["one"] } }]);
});

saved("changes close together are one write, about 300 ms after the last", async (marasi) => {
  const { marasi: sdk } = await marasi.open();
  const count = sdk.store("count", 0, { persist: true });
  await count.ready;
  for (let n = 1; n <= 50; n++) {
    count.set(n);
    await wait(10);
  }
  await wait(400);
  assert.deepEqual(marasi.values(), [["count", 50]]);
  const [first, second, last, ...more] = marasi.writes.map(([, body]) => body);
  assert.equal(first, 1);
  assert.ok(second > 20 && second < 40, `then ${second}`);
  assert.deepEqual([last, more], [50, []]);
});

saved("another client sees a change, and the last write wins for both", async (marasi) => {
  const [one, two] = [await marasi.open(), await marasi.open()].map((kit) => kit.marasi.store("view", 0, { persist: true }));
  await Promise.all([one.ready, two.ready]);
  one.set(1);
  await wait(50);
  assert.equal(get(two), 1);
  await wait(400);
  // Both at once: each keeps its own until the other's is known to be later.
  one.set(2);
  two.set(3);
  await wait(800);
  const [[, last]] = marasi.values();
  assert.deepEqual([get(one), get(two)], [last, last]);
});

saved("a change made before the saved value came goes on top of it", async (marasi) => {
  marasi.create({ kind: "marasi.store", name: "count", body: 41 });
  marasi.create({ kind: "marasi.store", name: "list", body: null });
  const { marasi: sdk } = await marasi.open();
  const count = sdk.store("count", 0, { persist: true });
  count.update((n) => n + 1);
  assert.equal(get(count), 1);
  const list = sdk.store("list", ["one"], { persist: true });
  await Promise.all([count.ready, list.ready]);
  assert.equal(get(count), 42);
  assert.equal(get(list), null, "null is a value too");
  await wait(20);
  assert.deepEqual(marasi.values(), [["count", 42], ["list", null]]);
});

saved("a refused write keeps the value and says why, until one is saved", async (marasi) => {
  const kit = await marasi.open();
  const text = kit.marasi.store("text", "", { persist: true });
  await text.ready;
  text.set("short");
  await wait(400);
  const long = "x".repeat(LIMIT + 1);
  text.set(long);
  await wait(400);
  assert.equal(get(text), long);
  assert.equal(get(text.error).code, "document_too_large");
  assert.deepEqual(marasi.values(), [["text", "short"]]);
  assert.match(kit.logged.at(-1).text, /"text" wasn't saved.*exceeds maximum size/);
  // Another client's write doesn't take away what isn't saved yet.
  marasi.put(IDS[0], "theirs");
  await wait(50);
  assert.equal(get(text), long);
  text.set("short again");
  await wait(400);
  assert.equal(get(text.error), null);
  assert.deepEqual(marasi.values(), [["text", "short again"]]);
});

saved("a value JSON can't hold is refused, and never sent", async (marasi) => {
  const { marasi: sdk } = await marasi.open();
  const store = sdk.store("odd", 1, { persist: true });
  await store.ready;
  for (const value of [undefined, NaN, new Map(), () => {}]) {
    store.set(value);
    await wait(20);
    assert.ok(get(store.error), String(value));
  }
  store.set(2);
  await wait(400);
  assert.equal(get(store.error), null);
  assert.deepEqual(marasi.writes, [["POST", 2]]);
  const unnamed = sdk.store(" spaced ", 1, { persist: true });
  await unnamed.ready;
  assert.equal(get(unnamed.error).code, "invalid_argument");
});

saved("closing saves what wasn't, and opening again waits for it", async (marasi) => {
  const kit = await marasi.open();
  const count = kit.marasi.store("count", 0, { persist: true });
  await count.ready;
  count.set(1);
  await wait(20);
  count.set(2);
  await kit.marasi.log("in order");
  assert.deepEqual(marasi.values(), [["count", 1]]);
  marasi.slow = 100;
  const again = kit.reopen().store("count", 0, { persist: true });
  await again.ready;
  assert.equal(get(again), 2);
});

saved("a change still on its way as the interface closes is saved, and nothing else gets through", async (marasi) => {
  const kit = await marasi.open();
  const count = kit.marasi.store("count", 0, { persist: true });
  await count.ready;
  count.set(1);
  kit.marasi.call("late").catch(() => {});
  kit.marasi.store("other", 0, { persist: true });
  // It has left the interface, and not reached the app.
  await Promise.resolve();
  const again = kit.reopen().store("count", 0, { persist: true });
  await again.ready;
  assert.equal(get(again), 1);
  assert.deepEqual(kit.client.calls.filter(({ path }) => /late/.test(path)), []);
});

saved("one that hangs as it closes holds the next up for a second at most", async (marasi) => {
  const kit = await marasi.open();
  await kit.marasi.store("count", 0, { persist: true }).ready;
  const again = kit.reopen({ hangs: true }).store("count", 0, { persist: true });
  let ready = false;
  again.ready.then(() => (ready = true));
  await wait(900);
  assert.equal(ready, false);
  await wait(200);
  assert.equal(ready, true);
  // Its port is closed by then.
  kit.port.postMessage({ id: 1, op: "store.set", args: ["count", "late", 9] });
  await wait(400);
  assert.deepEqual(marasi.values(), []);
});

saved("a new version, or turning it off, saves too; an uninstall doesn't", async (marasi) => {
  for (const [change, last] of [[{ digest: "d2", rig_token: "ext.2" }, 2], [{ status: "disabled", enabled: false, rig_token: "" }, 2], [null, 1]]) {
    marasi.docs.clear();
    const kit = await marasi.open();
    const count = kit.marasi.store("count", 0, { persist: true });
    await count.ready;
    count.set(1);
    await wait(20);
    count.set(2);
    await kit.marasi.log("in order");
    if (change) Object.assign(kit.summary, change);
    else kit.listed.length = 0;
    await kit.extensions.reload();
    assert.equal(kit.closed(), 1);
    await wait(20);
    assert.deepEqual(marasi.values(), [["count", last]]);
    marasi.clients.length = 0;
  }
});

saved("the app can save everything at once, such as before it changes project", async (marasi) => {
  const kit = await marasi.open();
  const count = kit.marasi.store("count", 0, { persist: true });
  await count.ready;
  count.set(1);
  await wait(20);
  count.set(2);
  await kit.marasi.log("in order");
  await kit.stores.saveBeforeLeaving();
  assert.deepEqual(marasi.values(), [["count", 2]]);
  // Once the app has left the project, nothing goes to the next one.
  count.set(3);
  await kit.marasi.log("in order");
  Object.assign(kit.status, { project: "/p/two.marasi", project_token: "run.2" });
  kit.extensions.clear();
  await wait(400);
  assert.deepEqual(marasi.values(), [["count", 2]]);
});

saved("what couldn't be reached is read and saved once the connection is back", async (marasi) => {
  marasi.create({ kind: "marasi.store", name: "count", body: 5 });
  const kit = await marasi.open();
  marasi.down = true;
  const count = kit.marasi.store("count", 0, { persist: true });
  await count.ready;
  assert.equal(get(count.error).code, "unreachable");
  count.update((n) => n + 1);
  marasi.down = false;
  kit.service.emit("stream.open", null);
  await wait(20);
  assert.equal(get(count), 6);
  assert.equal(get(count.error), null);
  assert.deepEqual(marasi.values(), [["count", 6]]);
  await wait(400);
  // Back, but it doesn't answer: what changed meanwhile isn't known, and a change can't be saved.
  marasi.down = true;
  kit.service.emit("stream.open", null);
  await wait(20);
  assert.equal(get(count.error), null);
  count.set(7);
  await wait(400);
  assert.ok(get(count.error));
  marasi.down = false;
  kit.service.emit("stream.open", null);
  await wait(400);
  assert.deepEqual([get(count.error), marasi.values()], [null, [["count", 7]]]);
});

saved("two clients that save a store first at once end up with one Document", async (marasi) => {
  const { marasi: sdk } = await marasi.open();
  const count = sdk.store("count", 0, { persist: true });
  await count.ready;
  // The other client's create gets there just before this one's.
  marasi.before = () => ((marasi.before = null), marasi.create({ kind: "marasi.store", name: "count", body: "theirs" }));
  count.set("ours");
  await wait(400);
  assert.deepEqual(marasi.values(), [["count", "ours"]]);
  assert.deepEqual([...marasi.docs.keys()], [IDS[0]]);
});

saved("a store copes with what Lua does to its Documents", async (marasi) => {
  marasi.create({ kind: "marasi.store", name: "count", body: { from: "Lua" } });
  // A second one of the same name never counts, whichever changed last.
  marasi.create({ kind: "marasi.store", name: "count", body: "another" });
  marasi.create({ kind: "other", name: "count", body: "not a store's" });
  const kit = await marasi.open();
  const count = kit.marasi.store("count", { n: 0 }, { persist: true });
  // It fails on what is saved: the change is lost, the store isn't.
  count.update((value) => ({ n: value.list?.length ?? value.n.toFixed(0) }));
  await count.ready;
  assert.deepEqual(get(count), { from: "Lua" });
  marasi.put(IDS[1], "changed");
  await wait(20);
  assert.deepEqual(get(count), { from: "Lua" });
  marasi.put(IDS[0], null);
  await wait(20);
  assert.equal(get(count), null);
  marasi.remove(IDS[1]);
  marasi.remove(IDS[0]);
  await wait(20);
  assert.deepEqual(get(count), { n: 0 }, "without one, it is as it began");
  count.set({ n: 1 });
  await wait(400);
  assert.deepEqual(marasi.values(), [["count", "not a store's"], ["count", { n: 1 }]]);
});

test("a store's operations check what they are given", async (t) => {
  const marasi = documents();
  const kit = await marasi.open();
  t.after(kit.close);
  await kit.marasi.ready();
  // On the port itself, as code that skips the SDK would.
  let calls = 1000;
  const raw = async (op, ...args) => {
    const answer = new Promise((resolve) => (kit.port.onmessage = ({ data }) => resolve(data)));
    kit.port.postMessage({ id: ++calls, op, args });
    const { result, error } = await answer;
    return error ? error.code : result;
  };
  assert.equal(await raw("store.set", "x", 1, 1), "not_open");
  assert.equal(await raw("store.open", { name: "x" }), "invalid_argument");
  assert.equal(await raw("store.open", "n".repeat(257)), "invalid_argument");
  assert.deepEqual(await raw("store.open", "x"), { found: false, value: null });
  assert.equal(await raw("store.open", "x"), "already_open");
  assert.equal(await raw("store.set", "x", 1, "1"), "invalid_argument");
  assert.deepEqual(marasi.writes, []);
});
