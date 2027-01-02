// Running an Extension action and going to its result, over the real
// extensions store, a fake Marasi and recording toast and modal stores.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { createExtensionsApi } from "../../stores/extensionsApi.js";
import { createExtensionsStore } from "../../stores/createExtensionsStore.js";
import { createInterfaceFocus } from "../../stores/createInterfaceFocus.js";
import { fakeServiceClient } from "../../stores/fakeServiceClient.js";
import { selectionIds } from "../../stores/selectionIds.js";
import { extensionItems, MAX_ITEMS } from "./actionItems.js";
import { armoryMenuFor } from "../armory/rowMenu.js";
import { checkpointMenuFor } from "../checkpoint/itemMenu.js";
import { entryMenuFor } from "../launchpad/entryMenu.js";
import { launchpadMenuFor } from "../launchpad/launchpadMenu.js";
import { menuFor } from "../ledger/rowMenu.js";
import { pairMenuFor } from "../logbook/pairMenu.js";
import { createFollower, toResult } from "./openTarget.js";
import { runAction } from "./runAction.js";

const ID = "0190a000-0000-7000-8000-000000000001";
const settled = () => new Promise((resolve) => setImmediate(resolve));

// `answer` is what the extension's route returns or does; `routes` adds the
// project's records and traffic.
async function setup({ answer = () => ({}), routes = {}, confirm, interfacesList = [{ id: "auto" }] } = {}) {
  const marasi = { digest: "d1", token: "run.1" };
  const sent = [];
  const client = fakeServiceClient({
    "GET /service/status": () => ({ project: "/p/one.marasi", project_token: marasi.token }),
    "GET /rigs": () => ({ items: [{ id: "auto", name: "Auto", status: "enabled", enabled: true, digest: marasi.digest, rig_token: "t1" }] }),
    "POST /rigs/auto/fn/mark": (_, body, headers) => {
      sent.push({ body, token: headers["X-Marasi-Rig-Token"] });
      return answer(body);
    },
    ...routes,
  });
  const extensions = createExtensionsStore(createExtensionsApi(client));
  await extensions.load();
  const path = writable("/ledger");
  const toasts = [];
  const toastStore = {
    trigger: (t) => `t${toasts.push(t)}`,
    close: (id) => closed.push(toasts[id.slice(1) - 1].message),
  };
  const closed = [];
  const asked = [];
  const modals = writable([]);
  const modalStore = {
    subscribe: modals.subscribe,
    trigger: (modal) => {
      asked.push(`${modal.title} ${modal.body}`);
      modal.response(confirm);
    },
  };
  const went = [];
  const ledger = {
    goToNumber: async (number) => (went.push(`#${number}`), { pair: { ID } }),
    selectPair: () => {},
    setQueryText: () => {},
    runQuery: (query) => went.push(query),
  };
  const logbook = { reload: async () => {}, open: (kind, id) => went.push(`${kind} ${id}`) };
  const goto = async (to) => {
    went.push(to);
    path.set(to.split("?")[0]);
  };
  const interfaces = writable(interfacesList);
  const focus = createInterfaceFocus();
  const follow = createFollower({ client, goto, ledger, logbook, toastStore, interfaces, focus });
  const run = (action, selection) =>
    runAction(
      { extension: { id: "auto", name: "Auto", digest: "d1" }, action: { id: "mark", label: "Mark", on: "pair", route: "mark", ...action } },
      selection,
      {
        extensions,
        resolve: (s, max) => selectionIds(client, s, max),
        path,
        follow,
        canOpenInterface: (id) => get(interfaces).some((e) => e.id === id),
        toastStore,
        modalStore,
      },
    );
  const said = () => toasts.map((t) => (t.action ? `${t.message} [${t.action.label}]` : t.message));
  return { marasi, client, extensions, path, modals, asked, sent, went, toasts, closed, said, run, interfaces, focus };
}

const row = (n) => ({ id: `p${n}` });

test("an action sends the picked ids, a query's pairs, or the project", async () => {
  const query = [];
  const { run, sent, said } = await setup({
    answer: () => ({ message: "Marked" }),
    routes: { "GET /traffic": (q) => (query.push(q), { items: [row(1), row(2)], index: { complete: true } }) },
  });
  await run({}, { ids: ["a", "b"] });
  await run({}, { query: "host = x", exclusion: ["image/png"], source_exclusion: ["armory"], as_of: "p9" });
  await run({ on: "project" }, null);
  assert.deepEqual(sent.map((s) => s.body), [{ type: "pair", ids: ["a", "b"] }, { type: "pair", ids: ["p2", "p1"] }, { type: "project" }]);
  assert.equal(sent[0].token, "t1");
  assert.deepEqual([query[0].q, query[0].exclude, query[0].exclude_source, query[0].as_of], ["host = x", ["image/png"], ["armory"], "p9"]);
  assert.deepEqual(said(), ["Auto: Marked", "Auto: Marked", "Auto: Marked"]);
});

test("nothing runs on over 1,000 items, on a query the index can't answer yet, or on none", async () => {
  let page = {};
  const { run, sent, said } = await setup({ routes: { "GET /traffic": ({ limit }) => ({ index: { complete: true }, ...page, items: (page.items ?? []).slice(0, limit) }) } });
  await run({}, { ids: Array.from({ length: MAX_ITEMS + 1 }, (_, i) => `p${i}`) });
  page = { items: [row(1)], index: { complete: false } };
  await run({}, { query: "hello" });
  page = { items: [] };
  await run({}, { query: "hello" });
  assert.deepEqual(sent, []);
  assert.deepEqual(said(), ["Up to 1,000 at a time", "Auto: Search index still building", "No requests to run on"]);
});

test("the menu lists each extension's actions on its kind, off with the reason above 1,000", () => {
  const action = (id, on) => ({ id, label: id, on, route: id });
  const extensions = [
    { id: "a", name: "A", digest: "d", actions: [action("mark", "pair"), action("scan", "project")] },
    { id: "b", name: "B", digest: "d", actions: [action("note", "finding")] },
  ];
  const [item] = extensionItems(extensions, "pair", { count: MAX_ITEMS });
  assert.deepEqual(item.sub.map((i) => i.heading ?? i.label), ["A", "mark"]);
  assert.equal(item.disabled, undefined);
  assert.equal(extensionItems(extensions, "pair", { count: MAX_ITEMS + 1 })[0].hint, "Up to 1,000 at a time");
  assert.deepEqual(extensionItems(extensions, "test_case"), []);
});

test("every pair menu offers the actions, on what it acts on", () => {
  const extensions = [{ id: "a", name: "A", digest: "d", actions: [{ id: "mark", label: "Mark", on: "pair", route: "mark" }] }];
  const pair = { ID: "p1", StatusCode: 200, Metadata: {} };
  const held = (Type, fields) => checkpointMenuFor({ ID: "p1", Type, text: "", ...fields }, { extensions });
  const hint = (items) => {
    const item = items.find((i) => i.id === "extensions");
    return item && (item.disabled ? item.hint : "on");
  };
  assert.deepEqual(
    [
      menuFor([pair], { extensions }),
      menuFor([pair], { extensions, all: true, count: null }),
      menuFor([pair], { extensions, all: true, count: 5000 }),
      entryMenuFor({ extensions, entries: [pair], ids: ["p1"] }),
      launchpadMenuFor({ extensions, entries: [pair] }),
      launchpadMenuFor({ extensions, entries: [] }),
      armoryMenuFor({ pairs: [pair], selection: { query: "x" }, count: 1001 }, { extensions }),
      pairMenuFor(pair, { extensions }),
      held("response"),
      held("websocket", { RequestID: "p2" }),
      held("request"),
    ].map(hint),
    ["on", "on", "Up to 1,000 at a time", "on", "on", "No entries", "Up to 1,000 at a time", "on", "on", "on", "Not sent yet"],
  );
});

test("a confirm action asks with the count, and runs only on yes", async () => {
  const no = await setup({ confirm: false });
  await no.run({ confirm: true }, { ids: ["a", "b", "c"] });
  assert.deepEqual([no.asked, no.sent], [["Mark? Run on 3 requests"], []]);
  const yes = await setup({ confirm: true });
  await yes.run({ confirm: true, on: "finding" }, { ids: ["a"] });
  await yes.run({ confirm: true, on: "project" }, null);
  assert.deepEqual([yes.asked, yes.sent.length], [["Mark? Run on 1 finding", "Mark? Run on the project"], 2]);
  // Behind a modal the question would wait unseen.
  yes.modals.set([{}]);
  await yes.run({ confirm: true }, { ids: ["a"] });
  assert.deepEqual([yes.sent.length, yes.said().at(-1)], [2, "Close the dialog first"]);
});

test("a choice made over another version of the extension or in another project doesn't run", async () => {
  const { marasi, extensions, run, sent, said } = await setup();
  marasi.digest = "d2";
  await extensions.reload();
  await run({}, { ids: ["a"] });
  // The project is another one by the time the selection is read.
  const other = await setup({
    routes: {
      "GET /traffic": async () => {
        other.marasi.token = "run.2";
        await other.extensions.reload();
        return { items: [row(1)], index: { complete: true } };
      },
    },
  });
  await other.run({}, { query: "" });
  assert.deepEqual([sent, other.sent], [[], []]);
  assert.deepEqual([...said(), ...other.said()], ["Rig changed", "Project changed"]);
});

const records = {
  [`GET /traffic/${ID}`]: { id: ID, number: 7 },
  [`GET /finding/${ID}`]: { id: ID },
  [`GET /test-case/${ID}`]: { id: ID },
  [`GET /launchpad/${ID}`]: { id: ID },
};
const TARGETS = [
  [{ type: "pair", id: ID }, ["/ledger", "#7"], "Pair not found"],
  [{ type: "finding", id: ID }, ["/logbook", `finding ${ID}`], "Finding not found"],
  [{ type: "test_case", id: ID }, ["/logbook", `testCase ${ID}`], "Test case not found"],
  [{ type: "launchpad", id: ID }, [`/launchpad?id=${ID}`], "Launchpad not found"],
  [{ type: "query", query: "highlight = 3" }, ["/ledger", "highlight = 3"], null],
];

test("a researcher still on the page goes to the result, or hears that it is gone", async () => {
  for (const [open, places, gone] of TARGETS) {
    const here = await setup({ answer: () => ({ open }), routes: records });
    await here.run({}, { ids: ["a"] });
    assert.deepEqual([here.went, here.said()], [places, []]);
    if (!gone) continue;
    const away = await setup({ answer: () => ({ open }) });
    await away.run({}, { ids: ["a"] });
    assert.deepEqual([away.went, away.said()], [[], [gone]]);
  }
});

test("leaving the page says it is still running, then offers Show, even after coming back", async () => {
  let finish;
  const { path, run, went, said, toasts } = await setup({ answer: () => new Promise((resolve) => (finish = resolve)), routes: records });
  const done = run({}, { ids: ["a"] });
  await settled();
  path.set("/logbook");
  path.set("/ledger");
  assert.deepEqual(said(), ["Auto: Mark is still running"]);
  finish({ message: "Marked 1", open: { type: "pair", id: ID } });
  await done;
  assert.deepEqual([went, said().slice(1)], [[], ["Auto: Marked 1 [Show]"]]);
  await toasts[1].action.response();
  assert.deepEqual(went, ["/ledger", "#7"]);
});

test("leaving while the selection is read counts, even after coming back before it runs", async () => {
  let read;
  const { path, run, went, said } = await setup({
    answer: () => ({ open: { type: "query", query: "x" } }),
    routes: { "GET /traffic": () => new Promise((resolve) => (read = () => resolve({ items: [row(1)], index: { complete: true } }))) },
  });
  const done = run({}, { query: "" });
  await settled();
  path.set("/logbook");
  path.set("/ledger");
  assert.deepEqual(said(), []);
  read();
  await done;
  assert.deepEqual([went, said()], [[], ["Auto: Mark is still running", "Auto: Mark finished [Show]"]]);
});

test("a result's Show goes with its project", async () => {
  const { modals, extensions, run, closed } = await setup({ answer: () => (modals.set([{}]), { open: { type: "query", query: "x" } }) });
  await run({}, { ids: ["a"] });
  await extensions.resync();
  assert.deepEqual(closed, []);
  extensions.clear();
  assert.deepEqual(closed, ["Auto: Mark finished"]);
});

test("a modal open when the action ends keeps the researcher where they are", async () => {
  const { modals, run, went, said } = await setup({ answer: () => (modals.set([{}]), { open: { type: "query", query: "x" } }) });
  await run({}, { ids: ["a"] });
  assert.deepEqual([went, said()], [[], ["Auto: Mark finished [Show]"]]);
});

test("an open that isn't a valid target is ignored", () => {
  for (const open of [
    "/settings",
    { type: "url", url: "https://x.test" },
    { type: "pair", id: "https://x.test" },
    { type: "query", query: " " },
    { type: "constructor", id: ID },
    { type: "interface", id: ID },
    { type: "interface", rig_id: ID },
    { type: "interface", extension_id: ID },
    { type: "interface", target: "other" },
    { type: "interface", focus: "ok", extra: 1 },
    { type: "interface", focus: "" },
    { type: "interface", focus: "   " },
    { type: "interface", focus: null },
    { type: "interface", focus: 42 },
  ]) {
    assert.deepEqual(toResult({ message: "Done", open }), { message: "Done", open: null }, JSON.stringify(open));
  }
  assert.deepEqual(toResult({ message: "Done", open: { type: "interface" } }), { message: "Done", open: { type: "interface" } });
  assert.deepEqual(toResult({ message: "Done", open: { type: "interface", focus: "row-42" } }), {
    message: "Done",
    open: { type: "interface", focus: "row-42" },
  });
  for (const value of [null, "x", [], { message: 3 }]) assert.deepEqual(toResult(value), { message: "", open: null });
});

test("an action returning open: { type: 'interface', focus } opens the invoked rig's own interface and delivers focus", async () => {
  const { run, went, said, focus } = await setup({ answer: () => ({ open: { type: "interface", focus: "finding-7" } }) });
  await run({}, { ids: ["a"] });
  assert.deepEqual([went, said()], [["/extension/auto"], []]);
  // Cold open: focus is buffered until the interface subscribes.
  const received = [];
  focus.subscribe("auto", (value) => received.push(value));
  assert.deepEqual(received, ["finding-7"]);

  // Without an enabled/allowed interface (no interface or iOS interfaces off), ignore cleanly without a dead Show toast.
  const disabled = await setup({
    answer: () => ({ message: "Queued", open: { type: "interface", focus: "finding-7" } }),
    interfacesList: [],
  });
  await disabled.run({}, { ids: ["a"] });
  assert.deepEqual([disabled.went, disabled.said()], [[], ["Auto: Queued"]]);
  const disabledReceived = [];
  disabled.focus.subscribe("auto", (value) => disabledReceived.push(value));
  assert.deepEqual(disabledReceived, []);
});

test("a refusal shows the extension's own message, else why Marasi refused", async (t) => {
  t.mock.method(console, "error", () => {});
  const refuse = (status, body) => ({ answer: () => ({ status, body }) });
  for (const [status, body, text] of [
    [404, { error: "not_found", message: "No token in this request" }, "Auto: No token in this request"],
    [400, { error: "lua_error", message: "routes.lua:3: boom" }, "Auto: routes.lua:3: boom"],
    [409, { error: "rig_changed", message: "the rig changed since its token was read" }, "Rig changed"],
    [409, { error: "rig_disabled" }, "Rig is off"],
    [500, { error: "internal_server_error" }, "Auto: Mark failed"],
  ]) {
    const { run, said } = await setup(refuse(status, body));
    await run({}, { ids: ["a"] });
    assert.deepEqual(said(), [text]);
  }
});
