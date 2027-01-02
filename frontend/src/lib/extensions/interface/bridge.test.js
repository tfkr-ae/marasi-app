// The bridge and the SDK together (testKit.js): what every interface can do,
// what it is refused, and what closes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openBridge } from "./bridge.js";
import { ID, messageFrom, openInterface, refusalOf } from "./testKit.js";

const settled = () => new Promise((resolve) => setImmediate(resolve));
const CALL = `POST /rigs/${ID}/fn/list`;

// Sends one message on the port itself, as code that skips the SDK would.
async function raw(kit, message) {
  const answer = new Promise((resolve) => (kit.port.onmessage = ({ data }) => resolve(data)));
  kit.port.postMessage(message);
  return answer;
}

test("a call reaches the extension's own route with both tokens, and waits for the port", async (t) => {
  const kit = await openInterface({ routes: { [CALL]: (_, body) => ({ got: body }) }, handOver: false });
  t.after(kit.close);
  const early = kit.marasi.call("list", { page: 2 });
  await settled();
  assert.equal(kit.client.calls.some((c) => c.path.includes("/fn/")), false);
  kit.hand();
  assert.deepEqual(await early, { got: { page: 2 } });
  await kit.marasi.ready();
  assert.deepEqual(await kit.marasi.call("list"), { got: {} });
  const { headers } = kit.client.calls.find((c) => c.path.includes("/fn/"));
  assert.deepEqual(headers, { "X-Marasi-Project-Token": "run.1", "X-Marasi-Rig-Token": "ext.1" });
});

test("a route named . or .. is refused, and sends nothing", async (t) => {
  const kit = await openInterface();
  t.after(kit.close);
  const sent = kit.client.calls.length;
  for (const route of [".", ".."]) assert.equal((await refusalOf(kit.marasi.call(route))).code, "invalid_argument");
  assert.equal(kit.client.calls.length, sent);
});

test("a refused call says why, without the control API's address or route", async (t) => {
  t.mock.method(console, "error", () => {});
  const answers = [
    [{ status: 422, body: { error: "too_old", message: "Nothing before 2020" } }, { code: "too_old", message: "Nothing before 2020" }],
    [{ status: 404, body: { error: "function_not_found" } }, { code: "function_not_found", message: "function not found" }],
  ];
  let answer;
  const kit = await openInterface({ routes: { [CALL]: () => answer } });
  t.after(kit.close);
  for (const [refused, said] of answers) {
    answer = refused;
    assert.deepEqual(await refusalOf(kit.marasi.call("list")), said);
  }
  assert.equal((await refusalOf(kit.marasi.call(""))).code, "invalid_argument");
  await assert.rejects(kit.marasi.call("list", () => {}), { name: "DataCloneError" });
});

test("an operation or a source that isn't listed is refused, and sends nothing", async (t) => {
  const kit = await openInterface({ permissions: ["traffic:read"] });
  t.after(kit.close);
  await kit.marasi.ready();
  const sent = kit.client.calls.length;
  for (const op of ["fetch", "constructor", "__proto__", "approve", null, { op: "call" }]) {
    assert.equal((await raw(kit, { id: 90, op, args: [] })).error.code, "unknown_operation", String(op));
  }
  assert.equal((await raw(kit, { id: 91, op: "listen", args: ["rig.log", "x"] })).error.code, "unknown_source");
  assert.equal(kit.client.calls.length, sent);
});

test("an operation and a source each need their permission, as granted now", async (t) => {
  const kit = await openInterface({ permissions: ["traffic:read"] });
  t.after(kit.close);
  const part = {
    operations: { ready: { permission: null, run: (mount) => mount.start() }, read: { permission: "traffic:read", run: () => "read" }, listen: { permission: null, run: (mount, source) => mount.listen(source, "all") } },
    sources: { traffic: { permission: "traffic:read", listen: () => () => {} } },
  };
  const { port1, port2 } = new MessageChannel();
  const bridge = openBridge(port1, { extension: { id: ID, digest: "d1" }, app: { extensions: kit.extensions, service: kit.service } }, [part]);
  const other = { port: port2 };
  t.after(() => (bridge.close(), port2.close()));
  assert.equal((await raw(other, { id: 1, op: "read" })).result, "read");
  assert.equal((await raw(other, { id: 2, op: "listen", args: ["traffic"] })).result, null);
  kit.summary.permissions = [];
  await kit.extensions.reload();
  assert.deepEqual((await raw(other, { id: 3, op: "read" })).error, { code: "permission_denied", message: "read needs traffic:read" });
  assert.equal((await raw(other, { id: 4, op: "listen", args: ["traffic"] })).error.code, "permission_denied");
});

test("an operation that names no permission can't be listed, nor one name twice", async () => {
  const open = (...parts) => () => openBridge(null, { extension: { id: ID }, app: {} }, parts);
  assert.throws(open({ operations: { read: { run: () => {} } } }), /read names no permission/);
  const part = { operations: { read: { permission: null, run: () => {} } } };
  assert.throws(open(part, part), /read is listed twice/);
});

test("only the extension's own events are forwarded, and only while something listens", async (t) => {
  const kit = await openInterface();
  t.after(kit.close);
  const got = [];
  const stops = [kit.marasi.on("saved", (data) => got.push(["a", data])), kit.marasi.on("saved", (data) => got.push(["b", data]))];
  await kit.marasi.ready();
  await settled();
  kit.service.emit("rig.event", { id: ID, event: "saved", payload: { n: 1 } });
  kit.service.emit("rig.event", { id: ID, event: "other", payload: { n: 2 } });
  kit.service.emit("rig.event", { id: "another", event: "saved", payload: { n: 3 } });
  await kit.marasi.log("in order");
  assert.deepEqual(got, [["a", { n: 1 }], ["b", { n: 1 }]]);
  for (const stop of stops) (stop(), stop());
  await kit.marasi.log("in order");
  assert.equal(kit.service.listeners("rig.event"), 0);
});

test("missed events are told once the new tokens are there", async (t) => {
  const kit = await openInterface({ routes: { [CALL]: (_q, _b, headers) => headers["X-Marasi-Rig-Token"] } });
  t.after(kit.close);
  const heard = new Promise((resolve) => kit.marasi.on_resync(() => resolve(kit.marasi.call("list"))));
  await kit.marasi.log("listening");
  kit.summary.rig_token = "ext.2";
  kit.service.emit("stream.open", null);
  assert.equal(await heard, "ext.2");
});

test("what goes wrong in the interface is logged, with what it logs itself", async (t) => {
  const kit = await openInterface();
  t.after(kit.close);
  kit.win.dispatchEvent(Object.assign(new Event("error"), { message: "Script error.", lineno: 4 }));
  kit.win.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: "no" }));
  kit.win.console.warn("careful", { a: 1 });
  await kit.marasi.log("x".repeat(9000), "loud");
  const lines = kit.logged.map(({ level, text }) => [level, text.length > 100 ? text.length : text]);
  assert.deepEqual(lines, [["error", "Script error. (line 4)"], ["error", "Unhandled rejection: no"], ["warn", 'careful {"a":1}'], ["info", 8192]]);
  assert.ok(kit.logged.every(({ id }) => id === ID));
});

test("a port from any window but the frame around it is ignored, and a second one too", async (t) => {
  const kit = await openInterface({ routes: { [CALL]: () => "real" }, handOver: false });
  t.after(kit.close);
  const { port1, port2 } = new MessageChannel();
  t.after(() => (port1.close(), port2.close()));
  let reached = 0;
  port1.onmessage = () => reached++;
  kit.win.dispatchEvent(messageFrom({}, { marasi: "port" }, [port2]));
  kit.hand();
  kit.win.dispatchEvent(messageFrom(kit.win.parent, { marasi: "port" }, [port2]));
  assert.equal(await kit.marasi.call("list"), "real");
  assert.equal(reached, 0);
});

// Each ends the bridge by itself: nothing more is sent for the interface.
const ends = {
  "it is turned off": (kit) => {
    kit.summary.status = "disabled";
    return kit.extensions.reload();
  },
  "it is removed": (kit) => {
    kit.listed.length = 0;
    return kit.extensions.reload();
  },
  "another version takes its place": (kit) => {
    kit.summary.digest = "d2";
    return kit.extensions.reload();
  },
  "the project is left": (kit) => kit.extensions.clear(),
};
for (const [what, end] of Object.entries(ends)) {
  test(`the bridge closes once ${what}`, async (t) => {
    const kit = await openInterface({ routes: { [CALL]: () => "answered" } });
    t.after(kit.close);
    kit.marasi.on("saved", () => {});
    await kit.marasi.call("list");
    await end(kit);
    assert.equal(kit.closed(), 1);
    assert.equal(kit.service.listeners("rig.event"), 0);
    const sent = kit.client.calls.length;
    kit.marasi.call("list");
    await settled();
    await settled();
    assert.equal(kit.client.calls.length, sent);
  });
}

test("a call after the app reached another Marasi goes nowhere, and closes the bridge", async (t) => {
  const kit = await openInterface({ routes: { [CALL]: () => "answered" } });
  t.after(kit.close);
  await kit.marasi.call("list");
  const sent = kit.client.calls.length;
  kit.instance.set({ where: "remote", returning: false });
  kit.marasi.call("list");
  await settled();
  await settled();
  assert.equal(kit.closed(), 1);
  assert.equal(kit.client.calls.length, sent);
});

test("Proxy-wrapped plain objects and arrays unwrap across SDK calls, documents, bytes, and queued calls", async (t) => {
  const DOC_ID = "01980000-0000-7000-8000-000000000001";
  const receivedBytes = [];
  const kit = await openInterface({
    handOver: false,
    routes: {
      [CALL]: (_, body) => ({ got: body }),
      [`POST /documents/rig/${ID}`]: (_, body) => ({ id: DOC_ID, revision: 1, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", ...body }),
      [`GET /documents/rig/${ID}/${DOC_ID}`]: () => ({ id: DOC_ID, kind: "config", name: "rules", revision: 1 }),
      [`POST /documents/rig/${ID}/${DOC_ID}/attachments`]: (query, raw) => {
        receivedBytes.push({ filename: query.filename, bytes: Array.from(raw) });
        return { id: DOC_ID, filename: query.filename, created_at: "2026-01-01T00:00:00Z" };
      },
    },
  });
  t.after(kit.close);

  // Queued before port arrival.
  const queued = kit.marasi.call("list", new Proxy({ page: 1, filters: new Proxy(["a", "b"], {}) }, {}));
  kit.hand();
  assert.deepEqual(await queued, { got: { page: 1, filters: ["a", "b"] } });

  // Nested proxies, null-prototype objects, shared/diamond references, double-wrapped proxies, and own __proto__.
  const shared = new Proxy({ k: "v" }, {});
  const nullProto = Object.assign(Object.create(null), { n: 7 });
  const withProtoKey = JSON.parse('{"__proto__":{"polluted":true},"ok":1}');
  const nested = new Proxy(
    {
      enabled: true,
      rules: new Proxy([new Proxy({ host: "example.com", tags: new Proxy(["x", undefined], {}) }, {})], {}),
      left: shared,
      right: shared,
      bare: new Proxy(nullProto, {}),
      double: new Proxy(new Proxy({ inner: 42 }, {}), {}),
      protoKey: new Proxy(withProtoKey, {}),
    },
    {},
  );
  const callRes = await kit.marasi.call("list", nested);
  assert.deepEqual(callRes.got, {
    enabled: true,
    rules: [{ host: "example.com", tags: ["x", undefined] }],
    left: { k: "v" },
    right: { k: "v" },
    bare: { n: 7 },
    double: { inner: 42 },
    protoKey: { ["__proto__"]: { polluted: true }, ok: 1 },
  });
  assert.equal(({}).polluted, undefined);

  // Documents create with Proxy options and body.
  const doc = await kit.marasi.documents.create(
    "config",
    new Proxy({ name: "rules", body: new Proxy({ hosts: new Proxy(["a.example"], {}) }, {}) }, {}),
  );
  assert.deepEqual(doc.body, { hosts: ["a.example"] });

  // Proxy containing Uint8Array (including subarray) and ArrayBuffer preserves exact bytes.
  const backing = new Uint8Array([10, 20, 30, 40]);
  const sub = backing.subarray(1, 3);
  const ab = new Uint8Array([99, 100]).buffer;
  await kit.marasi.documents.create_attachment(DOC_ID, new Proxy({ filename: "sub.bin", data: sub }, {}));
  await kit.marasi.documents.create_attachment(DOC_ID, new Proxy({ filename: "buf.bin", data: ab }, {}));
  assert.deepEqual(receivedBytes, [
    { filename: "sub.bin", bytes: [20, 30] },
    { filename: "buf.bin", bytes: [99, 100] },
  ]);
  const bytesCall = await kit.marasi.call("list", new Proxy({ u8: sub, ab }, {}));
  assert.deepEqual(Array.from(bytesCall.got.u8), [20, 30]);
  assert.deepEqual(Array.from(new Uint8Array(bytesCall.got.ab)), [99, 100]);
});

test("cyclic, deeply nested, uncloneable, and hostile proxies fail cleanly without hanging or breaking later calls", async (t) => {
  const kit = await openInterface({
    routes: {
      [CALL]: (_, body) => ({ got: body }),
    },
  });
  t.after(kit.close);

  // Cyclic proxies (self-referential proxy, cyclic target inside proxy, cyclic array proxy) don't stack-overflow.
  const rawSelf = { name: "a" };
  const cyclicProxy = new Proxy(rawSelf, {});
  rawSelf.self = cyclicProxy;
  assert.equal((await refusalOf(kit.marasi.documents.create("config", { name: "c1", body: cyclicProxy }))).code, "invalid_argument");

  const rawLoop = { name: "b" };
  rawLoop.self = rawLoop;
  assert.equal((await refusalOf(kit.marasi.documents.create("config", { name: "c2", body: new Proxy(rawLoop, {}) }))).code, "invalid_argument");

  const arrLoop = [];
  const arrProxy = new Proxy(arrLoop, {});
  arrLoop.push(arrProxy);
  assert.equal((await refusalOf(kit.marasi.documents.create("config", { name: "c3", body: arrProxy }))).code, "invalid_argument");

  // Deeply nested proxy chain past the depth guard rejects cleanly instead of overflowing the stack.
  let deep = new Proxy({ leaf: true }, {});
  for (let i = 0; i < 520; i++) deep = new Proxy({ next: deep }, {});
  await assert.rejects(kit.marasi.call("list", deep), { name: "DataCloneError" });

  // Functions (top-level, proxy-wrapped, nested inside a proxy) and non-cloneable values still reject with DataCloneError.
  await assert.rejects(kit.marasi.call("list", () => {}), { name: "DataCloneError" });
  await assert.rejects(kit.marasi.call("list", new Proxy(() => {}, {})), { name: "DataCloneError" });
  await assert.rejects(kit.marasi.call("list", new Proxy({ fn: () => {} }, {})), { name: "DataCloneError" });
  await assert.rejects(kit.marasi.call("list", new Proxy({ sym: Symbol("x") }, {})), { name: "DataCloneError" });
  await assert.rejects(kit.marasi.call("list", new Proxy(new Map(), {})), { name: "DataCloneError" });

  // Non-plain objects inside a proxy still fail bridge JSON validation as before.
  assert.equal(
    (await refusalOf(kit.marasi.documents.create("config", { name: "m", body: new Proxy({ m: new Map([[1, 2]]) }, {}) }))).code,
    "invalid_argument",
  );

  // Proxies with throwing traps and revoked proxies reject cleanly.
  const badGet = new Proxy({ a: 1 }, { get() { throw new Error("get boom"); } });
  const badKeys = new Proxy({ a: 1 }, { ownKeys() { throw new Error("keys boom"); } });
  const badProto = new Proxy({ a: 1 }, { getPrototypeOf() { throw new Error("proto boom"); } });
  const { proxy: revoked, revoke } = Proxy.revocable({ a: 1 }, {});
  revoke();
  await assert.rejects(kit.marasi.call("list", badGet), { message: "get boom" });
  await assert.rejects(kit.marasi.call("list", badKeys), { message: "keys boom" });
  await assert.rejects(kit.marasi.call("list", badProto), { message: "proto boom" });
  await assert.rejects(kit.marasi.call("list", revoked), { name: "TypeError" });

  // Hostile sparse-length array proxy doesn't hang.
  const hugeLen = new Proxy([], { get(target, prop, recv) { return prop === "length" ? 1e9 : Reflect.get(target, prop, recv); } });
  assert.equal((await kit.marasi.call("list", hugeLen)).got.length, 1e9);

  // Normal calls keep working after rejected calls.
  assert.deepEqual(await kit.marasi.call("list", { ok: true }), { got: { ok: true } });
});
