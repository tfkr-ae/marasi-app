// The extension's own Documents through the SDK (parts/documents.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ID, openInterface, refusalOf } from "./testKit.js";

const DOC = "01980000-0000-7000-8000-000000000001";
const FILE = "01980000-0000-7000-8000-000000000002";
const OWN = `/documents/extension/${ID}`;
const doc = { id: DOC, kind: "note", name: "One", revision: 3, created_at: "2026-12-28T10:00:00Z", updated_at: "2026-12-28T10:00:00Z", body: { a: 1 } };

const sentTo = (kit) => kit.client.calls.filter(({ path }) => path !== "/service/status" && path !== "/extensions");
async function open(t, routes = {}) {
  const kit = await openInterface({ routes });
  t.after(kit.close);
  return kit;
}

test("documents has the spec's methods, and reaches only the extension's own", async (t) => {
  const kit = await open(t, { [`GET ${OWN}/${DOC}`]: doc, [`GET ${OWN}`]: { items: [doc], next_cursor: null }, [`POST ${OWN}/batch-get`]: { items: [doc] } });
  const { documents } = kit.marasi;
  assert.deepEqual(Object.keys(documents).sort(), ["batch_get", "create", "create_attachment", "delete", "delete_attachment", "get", "get_attachment", "list", "list_attachments", "on", "rename", "update"]);
  assert.deepEqual(await documents.get(DOC), doc);
  assert.deepEqual(await documents.list("note", { limit: 2 }), { items: [doc], next_cursor: null });
  assert.deepEqual(await documents.list({ kind: "note", include_body: true }), { items: [doc], next_cursor: null });
  assert.deepEqual(await documents.batch_get([DOC]), [doc]);
  assert.deepEqual(sentTo(kit).map(({ query }) => query), [undefined, { kind: "note", limit: 2 }, { kind: "note", include_body: true }, undefined]);
  const sent = kit.client.calls.length;
  const other = `../another/${DOC}`;
  for (const method of ["get", "update", "rename", "delete", "list_attachments", "get_attachment", "create_attachment", "delete_attachment"]) {
    assert.equal((await refusalOf(documents[method](other, "x"))).code, "invalid_argument", method);
  }
  assert.equal((await refusalOf(documents.get_attachment(DOC, other))).code, "invalid_argument");
  assert.equal((await refusalOf(documents.batch_get([other]))).code, "invalid_argument");
  assert.equal(kit.client.calls.length, sent);
});

for (const kind of ["marasi.settings", "marasi.store"]) {
  test(`a ${kind} Document can be read, not written`, async (t) => {
    const kit = await open(t, { [`GET ${OWN}/${DOC}`]: { ...doc, kind } });
    const { documents } = kit.marasi;
    assert.equal((await documents.get(DOC)).kind, kind);
    const writes = [
      documents.create(kind, { name: "x", body: {} }),
      documents.update(DOC, { body: {} }),
      documents.rename(DOC, "x"),
      documents.delete(DOC),
      documents.create_attachment(DOC, { filename: "x", data: "x" }),
      documents.delete_attachment(DOC, FILE),
    ];
    for (const write of writes) assert.equal((await refusalOf(write)).code, "reserved_document");
    assert.ok(sentTo(kit).every(({ method }) => method === "GET"));
  });
}

test("a write sends its body and the revision it is over", async (t) => {
  const kit = await open(t, {
    [`GET ${OWN}/${DOC}`]: doc,
    [`POST ${OWN}`]: doc,
    [`PUT ${OWN}/${DOC}`]: { status: 412, body: { error: "revision_conflict", message: "document revision conflict: current revision is 4", revision: 4 } },
    [`POST ${OWN}/${DOC}/rename`]: doc,
    [`DELETE ${OWN}/${DOC}`]: { id: DOC },
  });
  const { documents } = kit.marasi;
  await documents.create("note", { name: "One", body: null });
  assert.deepEqual(await refusalOf(documents.update(DOC, { body: { a: 2 }, if_match: 3 })), { code: "revision_conflict", message: "document revision conflict: current revision is 4" });
  await documents.rename(DOC, "Two", { if_match: '"3"' });
  assert.deepEqual(await documents.delete(DOC), { id: DOC });
  const writes = sentTo(kit).filter(({ method }) => method !== "GET");
  assert.deepEqual(
    writes.map(({ method, body, headers }) => [method, body, headers["If-Match"]]),
    [["POST", { kind: "note", name: "One", body: null }, undefined], ["PUT", { body: { a: 2 } }, '"3"'], ["POST", { name: "Two" }, '"3"'], ["DELETE", undefined, undefined]],
  );
});

test("a body JSON would change on the way is refused", async (t) => {
  const kit = await open(t);
  const loop = {};
  loop.self = loop;
  for (const body of [new Map([["a", 1]]), { data: new Uint8Array(2) }, { n: NaN }, { n: 1n }, new Date(0), loop, [undefined]]) {
    assert.equal((await refusalOf(kit.marasi.documents.create("note", { name: "x", body }))).message, "body must hold only what JSON can");
  }
  assert.equal((await refusalOf(kit.marasi.documents.create("note", { name: "x" }))).message, "body is required");
  assert.equal((await refusalOf(kit.marasi.documents.update(DOC, { body: {}, if_match: "x" }))).message, "if_match must be a revision");
  assert.deepEqual(sentTo(kit), []);
});

test("an attachment's bytes survive both ways", async (t) => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  const meta = { id: FILE, document_id: DOC, filename: "a.bin", mime_type: "application/octet-stream", size: 256, created_at: "2026-12-28T10:00:00Z" };
  let stored;
  const kit = await open(t, {
    [`GET ${OWN}/${DOC}`]: doc,
    [`POST ${OWN}/${DOC}/attachments`]: ({ filename }, body) => ((stored = body), { ...meta, filename }),
    [`GET ${OWN}/${DOC}/attachments`]: { items: [meta] },
    [`GET ${OWN}/${DOC}/attachments/${FILE}`]: meta,
    [`GET ${OWN}/${DOC}/attachments/${FILE}/content`]: () => stored,
  });
  const { documents } = kit.marasi;
  assert.deepEqual(await documents.create_attachment(DOC, { filename: "a.bin", data: bytes }), meta);
  assert.deepEqual(await documents.list_attachments(DOC), [meta]);
  assert.deepEqual(await documents.get_attachment(DOC, FILE), { ...meta, data: bytes });
});

test("documents.on forwards the extension's own Documents only", async (t) => {
  const kit = await open(t);
  const got = [];
  kit.marasi.documents.on("updated", ({ id }) => got.push(id));
  await kit.marasi.log("in order");
  kit.service.emit("document.updated", { id: "mine", owner_type: "extension", owner_id: ID });
  kit.service.emit("document.updated", { id: "theirs", owner_type: "extension", owner_id: "another" });
  kit.service.emit("document.updated", { id: "a client's", owner_type: "client", owner_id: ID });
  kit.service.emit("document.created", { id: "new", owner_type: "extension", owner_id: ID });
  await kit.marasi.log("in order");
  assert.deepEqual(got, ["mine"]);
});
