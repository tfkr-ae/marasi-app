import { test } from "node:test";
import assert from "node:assert/strict";
import { extensionToast } from "./toast.js";
import { toastSettings } from "../toasts.js";

test("an extension's success, warning or error toast keeps its kind", () => {
  for (const kind of ["success", "warning", "error"]) {
    assert.deepEqual(extensionToast({ message: "Done", variant: kind }), toastSettings(kind, "Done"));
  }
});

test("any other variant shows as neutral", () => {
  for (const variant of ["primary", "secondary", "tertiary", "surface", "ghost", undefined]) {
    assert.deepEqual(extensionToast({ message: "x", variant }), toastSettings("neutral", "x"));
  }
});

test("should show an extension toast's message as text, so traffic it echoes can't inject markup", () => {
  const settings = extensionToast({ message: "Header: <script>alert(1)</script>" });
  assert.equal(settings.message, "Header: &lt;script&gt;alert(1)&lt;/script&gt;");
});
