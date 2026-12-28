import { test } from "node:test";
import assert from "node:assert/strict";
import { interfacesMayRun } from "./mayRun.js";

test("interfaces run everywhere but on iOS, which has to turn them on, and nowhere before the config is read", () => {
  const may = (DesktopOS, IOSExtensionInterfaces = false) => interfacesMayRun({ DesktopOS, IOSExtensionInterfaces });
  assert.deepEqual(["darwin", "windows", "linux", "android"].map((os) => may(os)), [true, true, true, true]);
  assert.deepEqual([may("ios"), may("ios", true), interfacesMayRun({})], [false, true, false]);
});
