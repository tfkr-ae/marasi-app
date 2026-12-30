import { test } from "node:test";
import assert from "node:assert/strict";
import { writable } from "svelte/store";
import { askModal, confirmModal, promptModal } from "./modals.js";

test("confirmModal escapes title and body and keeps the rest", () => {
  const response = () => {};
  const modal = confirmModal({
    title: 'Delete <img src=x onerror="alert(1)">?',
    body: `Delete "O'Brien & <co>"?`,
    buttonTextConfirm: "Delete",
    response,
  });
  assert.equal(modal.type, "confirm");
  assert.equal(modal.title, "Delete &lt;img src=x onerror=&quot;alert(1)&quot;&gt;?");
  assert.equal(modal.body, "Delete &quot;O&#39;Brien &amp; &lt;co&gt;&quot;?");
  assert.equal(modal.buttonTextConfirm, "Delete");
  assert.equal(modal.response, response);
  assert.equal("body" in confirmModal({ title: "<b>Notice</b>" }), false);
});

test("promptModal escapes title and body but keeps input value raw", () => {
  const modal = promptModal({
    title: "Rename <launchpad>",
    body: "Use <name> & label",
    value: 'A & "B" <C>',
    valueAttr: { type: "text", required: true },
    buttonTextSubmit: "Rename",
  });
  assert.equal(modal.type, "prompt");
  assert.equal(modal.title, "Rename &lt;launchpad&gt;");
  assert.equal(modal.body, "Use &lt;name&gt; &amp; label");
  assert.equal(modal.value, 'A & "B" <C>');
  assert.deepEqual(modal.valueAttr, { type: "text", required: true });
});

test("askModal resolves to the answer, and to false when the modal goes without one", async () => {
  const queue = writable([]);
  const store = { subscribe: queue.subscribe, trigger: (modal) => queue.update((q) => [...q, modal]) };
  const ask = async (end) => {
    const answer = askModal(store, { title: "Go?" });
    let modal;
    queue.subscribe(([first]) => (modal = first))();
    end(modal);
    queue.set([]);
    return answer;
  };
  assert.equal(await ask((modal) => modal.response(true)), true);
  assert.equal(await ask((modal) => modal.response(false)), false);
  assert.equal(await ask(() => {}), false);
});
