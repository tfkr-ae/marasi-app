import { test } from "node:test";
import assert from "node:assert/strict";
import { readPair, readPairMetadata, readPairs, toDetails } from "./trafficApi.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

test("toDetails preserves exact Response.RawBytes alongside UTF-8 Response.Raw", () => {
  const head = Buffer.from("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\n\r\n", "ascii");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe]);
  const raw = Buffer.concat([head, png]);

  const details = toDetails({
    id: "p1",
    number: 1,
    request: { method: "GET", host: "example.com", path: "/img.png", raw: Buffer.from("GET /img.png HTTP/1.1\r\n\r\n").toString("base64") },
    response: { status: "200 OK", status_code: 200, content_type: "image/png", length: png.length, raw: raw.toString("base64") },
  });

  assert.ok(details.Response.RawBytes instanceof Uint8Array);
  assert.deepEqual([...details.Response.RawBytes], [...raw]);
  assert.ok(details.Response.Raw.startsWith("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\n\r\n"));
});

test("toDetails sets Response.RawBytes to null when response.raw is absent or empty", () => {
  const details = toDetails({
    id: "p2",
    number: 2,
    request: { method: "GET", host: "example.com", path: "/pending" },
    response: {},
  });
  assert.equal(details.Response.RawBytes, null);
  assert.equal(details.Response.Raw, "");
});

test("toDetails carries which bodies search reads only in part, none from an older Marasi", () => {
  const cut = toDetails({ id: "a", request: {}, response: {}, index_cut: { request_body: false, response_body: true } });
  assert.deepEqual(cut.IndexCut, { Request: false, Response: true });
  assert.deepEqual(toDetails({ id: "a", request: {}, response: {} }).IndexCut, { Request: false, Response: false });
});

test("readPair reads via POST /traffic/read and returns null for missing pairs", async () => {
  const client = fakeServiceClient({
    "POST /traffic/read": (_, body) => ({
      items: body.ids.includes("p1") ? [{ id: "p1", number: 7, metadata: { tag: "a" } }] : [],
      missing: body.ids.filter((id) => id !== "p1"),
    }),
  });

  const full = await readPair(client, "p1");
  assert.equal(full.number, 7);
  assert.deepEqual(client.calls.at(-1), { method: "POST", path: "/traffic/read", query: undefined, body: { ids: ["p1"] } });

  const metaOnly = await readPair(client, "p1", { raw: false });
  assert.equal(metaOnly.number, 7);
  assert.deepEqual(client.calls.at(-1).body, { ids: ["p1"], raw: false });

  assert.equal(await readPair(client, "missing"), null);
});

test("readPair falls back once per connection to GET /traffic/{id} on 405 or 404, and resets on reconnect", async () => {
  for (const status of [405, 404]) {
    let modern = false;
    const client = fakeServiceClient({
      "POST /traffic/read": (_, body) =>
        modern
          ? { items: body.ids.map((id) => ({ id, number: 9 })), missing: [] }
          : { status, body: { error: status === 405 ? "http_error" : "not_found" } },
      "GET /traffic/p1": { id: "p1", number: 1 },
      "GET /traffic/p2": { id: "p2", number: 2 },
    });

    assert.equal((await readPair(client, "p1")).number, 1);
    assert.equal((await readPair(client, "p2", { raw: false })).number, 2);
    assert.equal(await readPair(client, "gone"), null);

    // POST /traffic/read was probed only once on this connection.
    assert.deepEqual(
      client.calls.map((c) => `${c.method} ${c.path}`),
      ["POST /traffic/read", "GET /traffic/p1", "GET /traffic/p2", "GET /traffic/gone"],
    );
    assert.deepEqual(client.calls[2].query, { raw: false });

    // Moving to a new connection clears the fallback cache and uses POST /traffic/read.
    modern = true;
    client.leave();
    assert.equal((await readPair(client, "p1")).number, 9);
    assert.equal(client.calls.at(-1).path, "/traffic/read");
  }
});

test("readPair rethrows transient errors without falling back or caching unsupported", async () => {
  let fail = true;
  const client = fakeServiceClient({
    "POST /traffic/read": () =>
      fail ? { status: 500, body: { error: "internal_server_error" } } : { items: [{ id: "p1", number: 3 }], missing: [] },
  });
  await assert.rejects(() => readPair(client, "p1"), /internal_server_error/);
  fail = false;
  assert.equal((await readPair(client, "p1")).number, 3);
  assert.deepEqual(client.calls.map((c) => `${c.method} ${c.path}`), ["POST /traffic/read", "POST /traffic/read"]);
});

test("readPairs chunks batches of 64 ids and falls back to GET on older Marasi", async () => {
  const ids = Array.from({ length: 70 }, (_, i) => `p${i}`);
  const modern = fakeServiceClient({
    "POST /traffic/read": (_, body) => ({
      items: body.ids.filter((id) => id !== "p5").map((id) => ({ id })),
      missing: body.ids.includes("p5") ? ["p5"] : [],
    }),
  });
  assert.deepEqual(await readPairs(modern, []), []);
  assert.equal(modern.calls.length, 0);

  const found = await readPairs(modern, ids);
  assert.equal(found.length, 69);
  assert.deepEqual(modern.calls.map((c) => c.body.ids.length), [64, 6]);

  const legacy = fakeServiceClient({
    "POST /traffic/read": { status: 405, body: { error: "http_error" } },
    "GET /traffic/a": { id: "a" },
  });
  assert.deepEqual(await readPairs(legacy, ["a", "missing"]), [{ id: "a" }]);
  assert.deepEqual(legacy.calls.map((c) => `${c.method} ${c.path}`), ["POST /traffic/read", "GET /traffic/a", "GET /traffic/missing"]);
});

test("readPairMetadata uses POST /traffic/read (raw: false), throws not_found when missing, and falls back to /metadata on 405", async () => {
  const modern = fakeServiceClient({
    "POST /traffic/read": (_, body) => ({
      items: body.ids[0] === "p1" ? [{ id: "p1", metadata: { has_note: 1 } }] : [],
      missing: body.ids[0] === "p1" ? [] : body.ids,
    }),
  });
  assert.deepEqual(await readPairMetadata(modern, "p1"), { has_note: 1 });
  assert.deepEqual(modern.calls.at(-1).body, { ids: ["p1"], raw: false });
  await assert.rejects(() => readPairMetadata(modern, "gone"), (err) => err.code === "not_found");
  // A missing pair must not poison the capability cache.
  assert.deepEqual(await readPairMetadata(modern, "p1"), { has_note: 1 });
  assert.ok(modern.calls.every((c) => c.path === "/traffic/read"));

  const legacy = fakeServiceClient({
    "POST /traffic/read": { status: 405, body: { error: "http_error" } },
    "GET /traffic/p1/metadata": { has_note: 1, legacy: true },
  });
  assert.deepEqual(await readPairMetadata(legacy, "p1"), { has_note: 1, legacy: true });
  assert.deepEqual(await readPairMetadata(legacy, "p1"), { has_note: 1, legacy: true });
  assert.deepEqual(
    legacy.calls.map((c) => `${c.method} ${c.path}`),
    ["POST /traffic/read", "GET /traffic/p1/metadata", "GET /traffic/p1/metadata"],
  );
});
