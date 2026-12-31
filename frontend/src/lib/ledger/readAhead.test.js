import { test } from "node:test";
import assert from "node:assert/strict";
import { createDetailsCache } from "./detailsCache.js";
import { createPairReads, MAX_LENGTH, ROWS_AHEAD } from "./readAhead.js";

const settle = () => new Promise((resolve) => setImmediate(resolve));

// A table of rows "a" to "h" behind a service whose reads answer by hand.
// Each read takes `ms` on the clock.
function drawer({ ms = 300 } = {}) {
  const rows = [..."abcdefgh"].map((ID) => ({ ID, StatusCode: 200, Length: 10 }));
  const reads = []; // { id, signal, answer, fail }, open ones only
  const asked = [];
  let clock = 0;
  const pairs = createPairReads({
    read: (id, { signal }) => {
      asked.push(id);
      return new Promise((resolve, reject) => {
        const entry = { id, signal };
        const end = (settleRead) => (value) => {
          reads.splice(reads.indexOf(entry), 1);
          clock += ms;
          settleRead(value);
        };
        entry.answer = end(resolve);
        entry.fail = end(reject);
        signal.addEventListener("abort", () => {
          reads.splice(reads.indexOf(entry), 1);
          reject(Object.assign(new Error("aborted"), { code: "aborted" }));
        });
        reads.push(entry);
      });
    },
    rowAt: (id, offset) => rows[rows.findIndex((row) => row.ID === id) + offset],
    cache: createDetailsCache(),
    now: () => clock,
  });
  const at = (id) => rows.findIndex((row) => row.ID === id);
  const details = (id) => ({ id, Request: { Raw: id }, Response: { Raw: id } });
  return {
    rows,
    pairs,
    details,
    open: () => reads.map((read) => read.id).join(""),
    asked: () => asked.splice(0).join(""),
    show: (id) => pairs.show(rows[at(id)]),
    async answer(id, value = details(id)) {
      reads.find((read) => read.id === id).answer(value);
      await settle();
    },
    async fail(id) {
      reads.find((read) => read.id === id).fail(new Error("offline"));
      await settle();
    },
    replace: (id, patch = {}) => (rows[at(id)] = { ...rows[at(id)], ...patch }),
  };
}

// Shows `from`, then steps to `to`, both read.
async function stepped(from, to, options) {
  const d = drawer(options);
  d.show(from);
  await d.answer(from);
  d.show(to);
  await d.answer(to);
  return d;
}

test("once a stepped-to pair has loaded, the next rows in that direction are read", async () => {
  const down = drawer();
  down.show("c");
  await down.answer("c");
  assert.equal(down.open(), "", "no direction yet");
  const shown = down.show("d");
  assert.equal(down.open(), "d", "nothing beside the shown pair's own read");
  await down.answer("d");
  assert.equal((await shown).id, "d");
  assert.equal(down.open(), "ef");
  await down.answer("e");
  await down.answer("f");
  assert.equal(down.show("e").id, "e", "at once");
  assert.equal(down.open(), "g");

  assert.equal((await stepped("f", "e")).open(), "dc");
  assert.equal((await stepped("b", "a")).open(), "", "stops at the table's end");
});

test("a fast connection reads nothing ahead", async () => {
  assert.equal((await stepped("a", "b", { ms: 5 })).open(), "");
});

test("a step takes over the read on its way, and the reads ahead stay within the limit", async () => {
  const d = await stepped("a", "b");
  d.asked();
  const shown = d.show("c");
  assert.equal(d.open(), "cd");
  await d.answer("c");
  assert.equal((await shown).id, "c");
  assert.equal(d.open(), "de");
  assert.equal(d.asked(), "e", "c was read once");
  assert.equal(ROWS_AHEAD, 2);
});

test("a jump, a turn and a close cancel the reads they leave behind", async () => {
  const jumped = await stepped("a", "b");
  jumped.show("g");
  await settle();
  assert.equal(jumped.open(), "g");
  await jumped.answer("g");
  assert.equal(jumped.open(), "", "a jump has no direction");

  const turned = await stepped("b", "c");
  turned.show("d");
  await turned.answer("d");
  assert.equal(turned.open(), "ef");
  assert.equal(turned.show("c").id, "c");
  assert.equal(turned.open(), "a", "b is kept already");

  const closed = await stepped("a", "b");
  closed.pairs.stop();
  await settle();
  assert.equal(closed.open(), "");
});

test("the shown pair's own read has the connection to itself", async () => {
  const d = await stepped("a", "b");
  const shown = d.show("c");
  d.show("d");
  d.replace("e");
  d.show("e");
  await settle();
  assert.equal(d.open(), "e");
  assert.equal(await shown, undefined, "another pair is shown");
});

test("a row that changed is read again, whether its read was kept or on its way", async () => {
  const d = await stepped("a", "b");
  await d.answer("c");
  d.replace("c");
  d.asked();
  d.show("c");
  await settle();
  assert.equal(d.asked(), "c");
  assert.equal(d.open(), "c", "and d waits for it");
  await d.answer("c");
  assert.equal(d.open(), "de");
  d.replace("d");
  d.show("d");
  await settle();
  assert.equal(d.open(), "d");
  assert.equal(d.asked(), "ded");
});

test("a failed read ahead is silent, isn't repeated, and the pair is read when shown", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const d = await stepped("a", "b");
  await d.fail("d");
  d.asked();
  let shown = d.show("c");
  await d.answer("c");
  assert.equal(d.asked(), "e", "not d again");
  shown = d.show("d");
  await settle();
  assert.equal(errors.mock.callCount(), 0);
  await d.fail("d");
  assert.equal(await shown, null);
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(d.open(), "", "nothing is read ahead of a failed pair");

  const gone = drawer();
  gone.show("a");
  await gone.answer("a");
  const missing = gone.show("b");
  await gone.answer("b", null);
  assert.equal(await missing, null);
  assert.equal(gone.open(), "", "nothing is read ahead of a gone pair");
});

test("a taken-over read that fails is read again before it shows as failed", async () => {
  const d = await stepped("a", "b");
  const shown = d.show("c");
  await d.fail("c");
  assert.equal(d.open(), "c");
  await d.answer("c");
  assert.equal((await shown).id, "c");
});

test("long responses are left out, and one of unknown length too big to keep is read ahead once", async () => {
  const d = drawer();
  d.rows[2].Length = MAX_LENGTH + 1;
  d.show("a");
  await d.answer("a");
  d.show("b");
  await d.answer("b");
  assert.equal(d.open(), "d");
  await d.answer("d", { id: "d", Request: { Raw: "d" }, Response: { Raw: "d".repeat(5 * 1024 * 1024) } });
  d.show("c");
  await d.answer("c");
  assert.equal(d.open(), "e");
});

test("a pair read ahead before Marasi stored its response isn't kept", async () => {
  const d = await stepped("a", "b");
  await d.answer("c", { id: "c", Request: { Raw: "c" }, Response: { Raw: "" } });
  assert.ok(d.show("c") instanceof Promise);
  await settle();
  assert.equal(d.open(), "c");
});

test("retry recovers a transiently failed read once, resumes read-ahead, and is a no-op when already loaded", async (t) => {
  t.mock.method(console, "error", () => {});
  const d = await stepped("a", "b");
  d.asked();
  // Drop mid-read on c (first the taken-over read-ahead fails, then its direct retry fails).
  const first = d.show("c");
  await d.fail("c");
  await d.fail("c");
  assert.equal(await first, null);
  assert.equal(d.open(), "");

  // Reconnect triggers a single retry that succeeds and resumes read-ahead.
  d.asked();
  const retried = d.pairs.retry();
  assert.ok(retried instanceof Promise);
  assert.equal(d.asked(), "c");
  await d.answer("c");
  assert.equal((await retried).id, "c");
  assert.equal(d.open(), "de");

  // Once loaded, a subsequent reconnect does not refetch c.
  d.asked();
  assert.equal(d.pairs.retry(), null);
  assert.equal(d.asked(), "");
});

test("retry settles cleanly on a 404/deleted pair without looping across reconnects", async (t) => {
  t.mock.method(console, "error", () => {});
  const d = drawer();
  // Pair initially gone (404 -> null): retry is a no-op.
  const gone = d.show("a");
  await d.answer("a", null);
  assert.equal(await gone, null);
  d.asked();
  assert.equal(d.pairs.retry(), null);
  assert.equal(d.asked(), "");

  // Pair failed offline, then deleted by the time reconnect runs: retries once and settles.
  const offline = d.show("b");
  await d.fail("b");
  assert.equal(await offline, null);
  d.asked();
  const retry = d.pairs.retry();
  assert.ok(retry instanceof Promise);
  await d.answer("b", null);
  assert.equal(await retry, null);
  assert.equal(d.asked(), "b");

  // Further reconnects do not loop.
  assert.equal(d.pairs.retry(), null);
  assert.equal(d.asked(), "");
});

test("stepping to another row aborts an in-flight retry, and reconnecting mid-read replaces the hanging read", async (t) => {
  t.mock.method(console, "error", () => {});
  const d = drawer();
  const first = d.show("a");
  await d.fail("a");
  assert.equal(await first, null);

  // Start retry for a, then step to b before a answers.
  const retryA = d.pairs.retry();
  const showB = d.show("b");
  await settle();
  assert.equal(await retryA, undefined, "aborted retry is ignored");
  assert.equal(d.open(), "b");
  await d.answer("b");
  assert.equal((await showB).id, "b");

  // A read still hanging in flight when reconnect arrives is replaced once.
  const hanging = d.show("c");
  d.asked();
  const replaced = d.pairs.retry();
  assert.ok(replaced instanceof Promise);
  await settle();
  assert.equal(await hanging, undefined, "hanging pre-reconnect read aborted");
  assert.equal(d.asked(), "c");
  await d.answer("c");
  assert.equal((await replaced).id, "c");
});
