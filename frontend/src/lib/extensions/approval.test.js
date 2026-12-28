import { test } from "node:test";
import assert from "node:assert/strict";
import { superseded } from "../service/errors.js";
import { reviewExtension, startInstall } from "./approval.js";

const extension = (status, fields = {}) => ({ id: "a", name: "JWT Notes", status, enabled: true, digest: "sha256:1", ...fields });

// The app around the flow: what it selected, the prompts it opened and what
// it toasted.
function setup(details) {
  const seen = { selected: [], prompts: [], toasts: [] };
  const app = {
    store: { select: (id) => seen.selected.push(id), details: async () => details },
    modalStore: { trigger: (modal) => seen.prompts.push([modal.component, modal.meta.ext.status]) },
    toastStore: { trigger: (toast) => seen.toasts.push(toast.message) },
  };
  return { app, seen };
}

test("an install opens the prompt only when the extension waits for approval", async () => {
  const waits = setup();
  await startInstall(waits.app, async () => extension("untrusted"));
  assert.deepEqual(waits.seen, { selected: ["a"], prompts: [["ApproveExtension", "untrusted"]], toasts: [] });

  for (const [ext, said] of [
    [extension("enabled"), "JWT Notes is running"],
    [extension("disabled", { enabled: false }), "JWT Notes installed"],
    [extension("error"), "JWT Notes didn&#39;t load"],
  ]) {
    const { app, seen } = setup();
    await startInstall(app, async () => ext);
    assert.deepEqual(seen, { selected: ["a"], prompts: [], toasts: [said] });
  }
});

test("a refused install says so, and one the app has moved on from says nothing", async () => {
  const { app, seen } = setup();
  const refused = Object.assign(new Error("no"), { code: "archive_too_large", body: { message: "too large" } });
  await startInstall(app, () => Promise.reject(refused));
  await startInstall(app, () => Promise.reject(superseded("POST /extensions")));
  assert.deepEqual(seen, { selected: [], prompts: [], toasts: ["Not installed: too large"] });
});

test("Review reads the extension afresh, and opens nothing for one that no longer waits", async () => {
  const waits = setup(extension("untrusted"));
  await reviewExtension(waits.app, "a");
  assert.deepEqual(waits.seen.prompts, [["ApproveExtension", "untrusted"]]);
  const running = setup(extension("enabled"));
  await reviewExtension(running.app, "a");
  assert.deepEqual(running.seen.prompts, []);
});

test("the prompt waits out a dialog that is still closing, which would take it away", async (t) => {
  const { document } = globalThis;
  t.after(() => (globalThis.document = document));
  let closing = true;
  globalThis.document = { querySelector: () => closing };
  const { app, seen } = setup(extension("untrusted"));
  const opening = [startInstall(app, async () => extension("untrusted")), reviewExtension(app, "a")];
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen.prompts, []);
  closing = false;
  await Promise.all(opening);
  assert.equal(seen.prompts.length, 2);
});
