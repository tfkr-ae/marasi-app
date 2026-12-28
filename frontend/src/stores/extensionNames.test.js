import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createExtensionNames } from "./createExtensionNames.js";

test("the names follow the service's extensions, and a cleared read is dropped", async () => {
  const names = createExtensionNames({ get: async (path) => ({ items: path === "/extensions" ? [{ id: "e1", name: "highlighter" }] : [] }) });
  await names.load();
  names.onChanged({ id: "e2", name: "notes" });
  assert.deepEqual([...get(names)], [["e1", "highlighter"], ["e2", "notes"]]);

  const late = names.load();
  names.clear();
  await late;
  assert.equal(get(names).size, 0);
});
