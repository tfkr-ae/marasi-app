import { test } from "node:test";
import assert from "node:assert/strict";
import { alertModal, confirmModal, promptModal } from "./modals.js";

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

test("alertModal escapes title and body and omits undefined fields", () => {
  const modal = alertModal({ title: "<b>Notice</b>" });
  assert.equal(modal.type, "alert");
  assert.equal(modal.title, "&lt;b&gt;Notice&lt;/b&gt;");
  assert.equal("body" in modal, false);
});
