// Extensions' notifications: their toasts, over a fake Marasi that holds the
// project's Client settings, and a toast store that closes as Skeleton's does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { timed } from "../lib/testTime.js";
import { createExtensionNotifications, NEXT_TOAST_MS } from "./createExtensionNotifications.js";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const PAIR = "0190a000-0000-7000-8000-000000000001";
const PREFIX = "extension.muted.";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const notify = (id, message, open) => ({ id, name: id.toUpperCase(), event: "notify", payload: { message, open } });

function fakeToasts() {
  let last = 0;
  const shown = [];
  return {
    shown,
    /** The toasts on screen, as text. */
    texts: () => shown.map((t) => (t.action ? `${t.message} [${t.action.label}]` : t.message)),
    trigger(toast) {
      const id = `t${++last}`;
      toast.callback?.({ id, status: "queued" });
      shown.push({ ...toast, id });
      return id;
    },
    close(id) {
      const at = shown.findIndex((t) => t.id === id);
      if (at < 0) return;
      const [toast] = shown.splice(at, 1);
      toast.callback?.({ id, status: "closed" });
    },
  };
}

// `muted` lists the extensions the project mutes. `marasi.answer`, when set,
// answers or refuses a write; `marasi.reading` holds back the settings' read.
function setup({ muted = [], canOpenInterface } = {}) {
  const marasi = { muted: new Set(muted), answer: null, reading: null, token: "run.1" };
  const mine = (headers) => headers["X-Marasi-Project-Token"] === marasi.token;
  const changed = { status: 409, body: { error: "project_changed" } };
  const routes = {
    "GET /service/status": () => ({ project: "/p/one.marasi", project_token: marasi.token }),
    "GET /rigs": { items: [] },
    "GET /client-settings/marasi-app": async () => {
      const items = [...marasi.muted].map((id) => ({ key: PREFIX + id, value: true }));
      await marasi.reading;
      return { items };
    },
  };
  for (const id of ["a", "b"]) {
    const path = `/client-settings/marasi-app/${PREFIX}${id}`;
    routes[`GET ${path}`] = () => (marasi.muted.has(id) ? { client: "marasi-app", key: PREFIX + id, value: true } : { status: 404, body: { error: "not_found" } });
    routes[`PUT ${path}`] = (_, { value }, headers) => marasi.answer ?? (mine(headers) ? (marasi.muted.add(id), { value }) : changed);
    routes[`DELETE ${path}`] = (_, __, headers) => marasi.answer ?? (mine(headers) ? (marasi.muted.delete(id), {}) : changed);
  }
  const toastStore = fakeToasts();
  const went = [];
  const client = fakeServiceClient(routes);
  const extensions = createExtensionsStore(createExtensionsApi(client));
  const notifications = createExtensionNotifications(client, extensions.call, canOpenInterface ? { canOpenInterface } : undefined);
  notifications.showOn(toastStore, (open, _still, options) => went.push(options?.rigId ? { open, rigId: options.rigId } : open));
  return { marasi, client, notifications, toastStore, went };
}

test("a notification is a toast with the extension's name, and Show only goes to its open when pressed", async () => {
  const { notifications, toastStore, went } = setup();
  await notifications.load();
  notifications.onEvent(notify("a", "Found a token", { type: "pair", id: PAIR }));
  notifications.onEvent(notify("b", "Scan finished", { type: "url", id: "https://evil.test" }));
  // Another event of the extension's own, and a notification without a message.
  notifications.onEvent({ ...notify("a", "x"), event: "progress" });
  notifications.onEvent(notify("a", " "));
  assert.deepEqual(toastStore.texts(), ["A: Found a token [Show]", "B: Scan finished"]);
  assert.deepEqual(went, []);
  toastStore.shown[0].action.response();
  assert.deepEqual(went, [{ open: { type: "pair", id: PAIR }, rigId: "a" }]);
});

test("a notify with open: { type: 'interface', focus } scopes to the emitting rig and omits Show without an interface", async () => {
  const { notifications, toastStore, went } = setup({ canOpenInterface: (id) => id === "a" });
  await notifications.load();
  notifications.onEvent(notify("a", "Bypass found", { type: "interface", focus: "row-9" }));
  notifications.onEvent(notify("b", "No UI", { type: "interface", focus: "row-9" }));
  assert.deepEqual(toastStore.texts(), ["A: Bypass found [Show]", "B: No UI"]);
  toastStore.shown[0].action.response();
  assert.deepEqual(went, [{ open: { type: "interface", focus: "row-9" }, rigId: "a" }]);
});

timed("a burst is one toast per extension, which counts what it replaced", async () => {
  const { notifications, toastStore } = setup();
  await notifications.load();
  for (let n = 1; n <= 20; n++) notifications.onEvent(notify("a", `Found ${n}`));
  notifications.onEvent(notify("b", "Done"));
  assert.deepEqual(toastStore.texts(), ["A: Found 1", "B: Done"]);
  await wait(NEXT_TOAST_MS + 50);
  assert.deepEqual(toastStore.texts(), ["B: Done", "A: Found 20 (+19)"]);

  // Dismissed, the count starts over.
  toastStore.close(toastStore.shown[1].id);
  await wait(NEXT_TOAST_MS + 50);
  notifications.onEvent(notify("a", "Found 21"));
  assert.deepEqual(toastStore.texts(), ["B: Done", "A: Found 21"]);
});

timed("a muted extension shows nothing, what it was showing goes, and the project keeps it", async () => {
  const { marasi, notifications, toastStore } = setup({ muted: ["b"] });
  await notifications.load();
  notifications.onEvent(notify("b", "Muted already"));
  notifications.onEvent(notify("a", "One"));
  notifications.onEvent(notify("a", "Two"));
  await notifications.setMuted("a", true);
  await wait(NEXT_TOAST_MS + 50);
  notifications.onEvent(notify("a", "Three"));
  assert.deepEqual(toastStore.texts(), []);
  assert.deepEqual([...marasi.muted].sort(), ["a", "b"]);

  await notifications.setMuted("b", false);
  notifications.onEvent(notify("b", "Heard"));
  assert.deepEqual(toastStore.texts(), ["B: Heard"]);
  assert.deepEqual([...get(notifications)], ["a"]);
});

test("a mute Marasi refuses is taken back", async () => {
  const { marasi, notifications } = setup();
  await notifications.load();
  marasi.answer = { status: 500, body: { error: "internal_server_error" } };
  await assert.rejects(notifications.setMuted("a", true));
  assert.deepEqual([...get(notifications)], []);
});

test("a mute doesn't land in a project another client switched to", async () => {
  const { marasi, notifications } = setup();
  await notifications.load();
  await notifications.setMuted("b", true);
  marasi.token = "run.2";
  await assert.rejects(notifications.setMuted("a", true), { code: "project_changed" });
  assert.deepEqual([[...marasi.muted], [...get(notifications)]], [["b"], ["b"]]);
});

test("notifications wait until the project's muted extensions are read", async () => {
  const { marasi, notifications, toastStore } = setup({ muted: ["b"] });
  let read;
  marasi.reading = new Promise((resolve) => (read = resolve));
  const loading = notifications.load();
  notifications.onEvent(notify("a", "Started"));
  notifications.onEvent(notify("b", "Muted"));
  assert.deepEqual(toastStore.texts(), []);
  read();
  await loading;
  assert.deepEqual(toastStore.texts(), ["A: Started"]);
});

test("a read that crosses a mute doesn't undo it", async () => {
  const { marasi, notifications } = setup();
  await notifications.load();
  let read;
  marasi.reading = new Promise((resolve) => (read = resolve));
  const resync = notifications.load();
  await notifications.setMuted("a", true);
  read();
  await resync;
  assert.deepEqual([...get(notifications)], ["a"]);
});

test("another project shows none of the last one's notifications or mutes", async () => {
  const { marasi, notifications, toastStore } = setup({ muted: ["b"] });
  await notifications.load();
  notifications.onEvent(notify("a", "Old project"));
  notifications.clear();
  assert.deepEqual(toastStore.texts(), []);
  assert.deepEqual([...get(notifications)], []);
  marasi.muted.clear();
  await notifications.load();
  notifications.onEvent(notify("b", "New project"));
  assert.deepEqual(toastStore.texts(), ["B: New project"]);
});

test("another client's mute event rereads only that key, stops its notifications, and ignores own write echoes", async () => {
  const { marasi, client, notifications, toastStore } = setup();
  await notifications.load();
  notifications.onEvent(notify("a", "Live"));
  assert.deepEqual(toastStore.texts(), ["A: Live"]);

  // Another client mutes `a`: only that key is read, its open toast closes, and later notifies stay silent.
  marasi.muted.add("a");
  const before = client.calls.length;
  await notifications.onSettingUpdated({ client: "marasi-app", key: `${PREFIX}a` });
  assert.deepEqual(
    client.calls.slice(before).map((c) => `${c.method} ${c.path}`),
    [`GET /client-settings/marasi-app/${PREFIX}a`],
  );
  assert.deepEqual([...get(notifications)], ["a"]);
  assert.deepEqual(toastStore.texts(), []);
  notifications.onEvent(notify("a", "Silenced"));
  assert.deepEqual(toastStore.texts(), []);

  // Unrelated client or unrelated key does nothing.
  const beforeOther = client.calls.length;
  await notifications.onSettingUpdated({ client: "other-app", key: `${PREFIX}b` });
  await notifications.onSettingUpdated({ client: "marasi-app", key: "editor.hidden_headers" });
  assert.equal(client.calls.length, beforeOther);

  // Another client unmutes `a`: deleted event unmutes immediately without any GET.
  marasi.muted.delete("a");
  const beforeDel = client.calls.length;
  notifications.onSettingDeleted({ client: "marasi-app", key: `${PREFIX}a` });
  assert.equal(client.calls.length, beforeDel);
  assert.deepEqual([...get(notifications)], []);
  notifications.onEvent(notify("a", "Heard again"));
  assert.deepEqual(toastStore.texts(), ["A: Heard again"]);

  // Own write echoes (both update and delete) are ignored with zero GETs.
  await notifications.setMuted("b", true);
  const afterOwnPut = client.calls.length;
  await notifications.onSettingUpdated({ client: "marasi-app", key: `${PREFIX}b` });
  assert.equal(client.calls.length, afterOwnPut);

  await notifications.setMuted("b", false);
  const afterOwnDel = client.calls.length;
  notifications.onSettingDeleted({ client: "marasi-app", key: `${PREFIX}b` });
  assert.equal(client.calls.length, afterOwnDel);
});
