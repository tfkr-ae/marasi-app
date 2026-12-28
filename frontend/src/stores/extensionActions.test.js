// The actions running extensions offer, over the real extensions store and a
// fake Marasi that holds their manifests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createExtensionActions } from "./createExtensionActions.js";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const settled = () => new Promise((resolve) => setImmediate(resolve));
const action = (id, on = "pair") => ({ id, label: id, on, route: id });

function setup(installed) {
  const marasi = { extensions: installed, down: false };
  const summary = ({ actions, ...e }) => ({ name: e.id, status: "enabled", enabled: true, digest: `d-${e.id}`, extension_token: "t", ...e });
  const routes = {
    "GET /service/status": () => ({ project: "/p/one.marasi", project_token: "run.1" }),
    "GET /extensions": () => ({ items: marasi.extensions.map(summary) }),
  };
  for (const { id } of installed) {
    routes[`GET /extensions/${id}`] = () => {
      if (marasi.down) return { status: 500, body: { error: "internal_server_error" } };
      const e = marasi.extensions.find((x) => x.id === id);
      return { ...summary(e), manifest: { actions: e.actions } };
    };
  }
  const client = fakeServiceClient(routes);
  const extensions = createExtensionsStore(createExtensionsApi(client));
  const actions = createExtensionActions(extensions);
  const reads = (id) => client.calls.filter((c) => c.path === `/extensions/${id}`).length;
  const offered = () => get(actions).map((e) => [e.name, e.actions.map((a) => a.id)]);
  return { marasi, extensions, reads, offered, summary };
}

test("only running extensions with actions offer them, each manifest read once per version", async () => {
  const { marasi, extensions, reads, offered, summary } = setup([
    { id: "zeta", actions: [action("scan", "project")] },
    { id: "alpha", actions: [action("mark"), action("note", "finding")] },
    { id: "off", status: "disabled", actions: [action("x")] },
    { id: "plain", actions: undefined },
  ]);
  await extensions.load();
  await settled();
  assert.deepEqual(offered(), [["alpha", ["mark", "note"]], ["zeta", ["scan"]]]);
  await extensions.reload();
  await settled();
  assert.deepEqual([reads("alpha"), reads("zeta"), reads("off")], [1, 1, 0]);

  // A new version's actions replace the old ones, which go at once.
  marasi.extensions[1] = { id: "alpha", digest: "d-new", actions: [action("mark2")] };
  extensions.onChanged(summary(marasi.extensions[1]));
  assert.deepEqual(offered(), [["zeta", ["scan"]]]);
  await settled();
  assert.deepEqual(offered(), [["alpha", ["mark2"]], ["zeta", ["scan"]]]);

  extensions.onChanged(summary({ ...marasi.extensions[1], status: "disabled" }));
  assert.deepEqual(offered(), [["zeta", ["scan"]]]);
  extensions.clear();
  assert.deepEqual(offered(), []);
});

test("a manifest that couldn't be read is read again with the next list, not on every change", async (t) => {
  t.mock.method(console, "error", () => {});
  const { marasi, extensions, reads, offered } = setup([{ id: "alpha", actions: [action("mark")] }]);
  marasi.down = true;
  await extensions.load();
  await settled();
  extensions.setTab("logs");
  await settled();
  assert.equal(reads("alpha"), 1);
  marasi.down = false;
  await extensions.reload();
  await settled();
  assert.deepEqual(offered(), [["alpha", ["mark"]]]);
});
