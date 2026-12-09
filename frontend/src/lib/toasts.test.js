import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LONG_TOAST_MS,
  SHORT_TOAST_MS,
  TOAST_KINDS,
  toastDone,
  toastError,
  toastJump,
  toastSettings,
  toastSuccess,
  toastUndo,
  toastWarning,
} from "./toasts.js";
import { superseded } from "./service/errors.js";

const recorder = () => {
  const toasts = [];
  return { toasts, store: { trigger: (toast) => (toasts.push(toast), `t${toasts.length}`) } };
};

test("each kind has its own colour", () => {
  const backgrounds = TOAST_KINDS.map((kind) => toastSettings(kind, "x").background);
  assert.deepEqual(backgrounds, ["toast-neutral", "variant-filled-success", "variant-filled-warning", "variant-filled-error"]);
});

test("an unknown kind is neutral", () => {
  assert.deepEqual(toastSettings("primary", "x"), toastSettings("neutral", "x"));
});

test("confirmations are short; warnings, errors and toasts with a button are long", () => {
  assert.equal(toastSettings("neutral", "x").timeout, SHORT_TOAST_MS);
  assert.equal(toastSettings("success", "x").timeout, SHORT_TOAST_MS);
  assert.equal(toastSettings("warning", "x").timeout, LONG_TOAST_MS);
  assert.equal(toastSettings("error", "x").timeout, LONG_TOAST_MS);
  assert.equal(toastSettings("neutral", "x", { action: { label: "Undo", response() {} } }).timeout, LONG_TOAST_MS);
});

test("a sticky toast stays until it is dismissed", () => {
  const settings = toastSettings("warning", "Lost connection", { sticky: true });
  assert.equal(settings.autohide, false);
  assert.equal(settings.timeout, undefined);
  // It shows its whole message, where others stop at three lines.
  assert.equal(settings.classes, "toast-full");
  assert.equal(toastSettings("warning", "x").classes, undefined);
});

test("the kind helpers show their kind and return the toast's id", () => {
  const { toasts, store } = recorder();
  assert.equal(toastDone(store, "Copied"), "t1");
  toastSuccess(store, "Reconnected");
  toastWarning(store, "Pair not found");
  assert.deepEqual(toasts, [
    toastSettings("neutral", "Copied"),
    toastSettings("success", "Reconnected"),
    toastSettings("warning", "Pair not found"),
  ]);
});

test("a jump toast is neutral and its button leaves for the page", () => {
  const { toasts, store } = recorder();
  let went = false;
  toastJump(store, "Sent to a new launchpad", "Jump to Launchpad", () => (went = true));
  const [toast] = toasts;
  assert.equal(toast.background, "toast-neutral");
  assert.equal(toast.action.label, "Jump to Launchpad");
  toast.action.response();
  assert.equal(went, true);
});

test("an undo toast is neutral with an Undo button", () => {
  const { toasts, store } = recorder();
  let undone = false;
  toastUndo(store, "Hid Time", () => (undone = true));
  assert.equal(toasts[0].background, "toast-neutral");
  assert.equal(toasts[0].action.label, "Undo");
  toasts[0].action.response();
  assert.equal(undone, true);
});

test("an error toast names the message and the error", () => {
  const { toasts, store } = recorder();
  toastError(store, "Failed to create launchpads", new Error("refused"));
  assert.deepEqual(toasts, [toastSettings("error", "Failed to create launchpads: Error: refused")]);
});

test("an action a connection switch stopped shows no toast", () => {
  const { toasts, store } = recorder();
  toastError(store, "Failed to create launchpads", superseded("POST /launchpad"));
  assert.deepEqual(toasts, []);
});

test("shows a toast's message and action label as text, never as markup", () => {
  const settings = toastSettings("neutral", `Added <img src=x onerror="alert('1')"> & co`, {
    action: { label: "<b>Undo</b>", response: () => {} },
  });
  assert.equal(settings.message, "Added &lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt; &amp; co");
  assert.equal(settings.action.label, "&lt;b&gt;Undo&lt;/b&gt;");
});
