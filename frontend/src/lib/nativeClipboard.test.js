import { test } from "node:test";
import assert from "node:assert/strict";
import { readClipboardThroughGo } from "./nativeClipboard.js";

const denied = async () => {
  throw new DOMException("Read permission denied.", "NotAllowedError");
};

test("on Windows, where the web view may not read the clipboard, Go reads it", async () => {
  const clipboard = { readText: denied };
  await readClipboardThroughGo(clipboard, async () => "windows", async () => "from Go");
  assert.equal(await clipboard.readText(), "from Go");
});

test("elsewhere, and when the OS is unknown, the web view's own reading stays", async () => {
  for (const os of [async () => "darwin", async () => "linux", denied]) {
    const clipboard = { readText: denied };
    await readClipboardThroughGo(clipboard, os, async () => "from Go");
    assert.equal(clipboard.readText, denied);
  }
});
