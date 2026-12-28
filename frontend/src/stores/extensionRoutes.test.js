// The Routes tab's store over the real extensions store and a fake Marasi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { createExtensionRoutes } from "./createExtensionRoutes.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const EXT = { id: "alpha", status: "enabled", index: { routes: { scan: { readonly: false, description: "Scan it" }, constructor: { readonly: true } } } };

// `fn` answers a call of the scan route. Marasi's own answers take 100 ms on
// the test's clock, so time spent on anything but the call shows.
async function setup(fn) {
  const clock = { ms: 0 };
  const slow = (body) => () => ((clock.ms += 100), body);
  const client = fakeServiceClient({
    "GET /service/status": slow({ project: "/p/one.marasi", project_token: "run.1" }),
    "GET /extensions": slow({ items: [{ id: "alpha", name: "Alpha", status: "enabled", enabled: true, extension_token: "token-alpha" }] }),
    "POST /extensions/alpha/fn/scan": async (_, body) => {
      const answer = await fn(body);
      clock.ms += 14;
      return answer;
    },
  });
  const extensions = createExtensionsStore(createExtensionsApi(client));
  await extensions.load();
  const routes = createExtensionRoutes(extensions.callRoute, () => clock.ms);
  const view = (ext = EXT) => get(routes).of(ext);
  return { client, extensions, routes, view };
}

test("the picker lists each route by name, and keeps the pick and each route's input", async () => {
  const { routes, view } = await setup();
  assert.deepEqual(view().routes, [
    { name: "constructor", description: "", readonly: true },
    { name: "scan", description: "Scan it", readonly: false },
  ]);
  assert.equal(view().route.name, "constructor");
  assert.equal(view().input, "{}");
  routes.pick("alpha", "scan");
  routes.edit("alpha", "scan", '{"a":1}');
  routes.pick("alpha", "constructor");
  assert.equal(view().input, "{}");
  routes.pick("alpha", "scan");
  assert.equal(view().input, '{"a":1}');
  // An update can drop the picked route.
  assert.equal(view({ ...EXT, index: { routes: { other: {} } } }).route.name, "other");
  assert.equal(view({ ...EXT, index: null }).route, null);
});

test("Call is off for invalid JSON and for an extension that isn't running", async () => {
  const { routes, view, client } = await setup();
  routes.pick("alpha", "scan");
  assert.equal(view().blocked, "");
  assert.equal(view({ ...EXT, status: "disabled" }).blocked, "Not running");
  routes.edit("alpha", "scan", '{"a":');
  assert.deepEqual([view().invalid, view().blocked], [true, "Not valid JSON"]);
  const sent = client.calls.length;
  await routes.call(EXT);
  assert.equal(client.calls.length, sent);
  // Marasi reads no input as {}.
  routes.edit("alpha", "scan", " \n");
  assert.equal(view().blocked, "");
});

test("a call sends the input with both tokens and shows the answer, its status and its time", async () => {
  let answer;
  const { routes, view, client } = await setup(() => new Promise((resolve) => (answer = resolve)));
  routes.pick("alpha", "scan");
  routes.edit("alpha", "scan", '{"ids":["x"]}');
  const calling = routes.call(EXT);
  assert.deepEqual([view().calling, view().blocked, view().result], [true, "Calling", null]);
  await new Promise((resolve) => setImmediate(resolve));
  // The input stays editable meanwhile.
  routes.edit("alpha", "scan", '{"ids":[]}');
  answer({ message: "Done" });
  await calling;
  assert.deepEqual(view().result, { ok: true, status: 200, ms: 14, text: '{\n  "message": "Done"\n}' });
  assert.deepEqual([view().calling, view().input], [false, '{"ids":[]}']);
  const { body, headers } = client.calls.at(-1);
  assert.deepEqual(body, { ids: ["x"] });
  assert.deepEqual(headers, { "X-Marasi-Project-Token": "run.1", "X-Marasi-Extension-Token": "token-alpha" });
});

test("a refusal shows the extension's own code and message, and the time of the call alone", async () => {
  let answer = { status: 404, body: { error: "not_found", message: "No such order" } };
  const { routes, view } = await setup(() => answer);
  routes.pick("alpha", "scan");
  // The extensions store reads the list again for a not_found.
  await routes.call(EXT);
  assert.deepEqual(view().result, { ok: false, status: 404, ms: 14, code: "not_found", message: "No such order" });
  // Marasi's own are in the app's words, without the code.
  for (const [status, body, message] of [
    [503, { error: "extension_busy" }, "Extension is busy"],
    [404, { error: "function_not_found" }, "Route is gone"],
    [409, { error: "extension_changed", message: "the extension changed since its token was read" }, "Extension changed"],
    [500, { error: "internal_server_error" }, "Not called"],
  ]) {
    answer = { status, body };
    await routes.call(EXT);
    assert.deepEqual(view().result, { ok: false, status, ms: 14, code: "", message });
  }
});

test("another project shows nothing of the last one's calls", async () => {
  let answer;
  const { routes, view, extensions } = await setup(() => new Promise((resolve) => (answer = resolve)));
  routes.pick("alpha", "scan");
  const calling = routes.call(EXT);
  await new Promise((resolve) => setImmediate(resolve));
  extensions.clear();
  routes.clear();
  answer({ message: "late" });
  await calling;
  routes.pick("alpha", "scan");
  assert.deepEqual([view().calling, view().result, view().input], [false, null, "{}"]);
});
