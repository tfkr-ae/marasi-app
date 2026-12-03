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
