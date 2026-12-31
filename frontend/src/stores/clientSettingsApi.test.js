import assert from "node:assert/strict";
import test from "node:test";
import { clearClientSettingsCache, createClientSettings, primeClientSettings, seedClientSettings } from "./clientSettingsApi.js";

test("primeClientSettings coalesces list and get reads into one GET and invalidates on write/delete", async () => {
  const calls = [];
  let items = [
    { key: "editor.hidden_headers", value: ["date"] },
    { key: "ledger.exclusion", value: ["image/*"] },
    { key: "ledger.highlight.1", value: "Auth" },
    { key: "ledger.saved_query.a", value: { name: "Errors" } },
  ];
  const client = {
    async get(path, query) {
      calls.push({ method: "GET", path, query });
      if (path === "/client-settings/marasi-app") {
        const prefix = query?.prefix ?? "";
        return { items: prefix ? items.filter((i) => i.key.startsWith(prefix)) : items };
      }
      const key = decodeURIComponent(path.replace("/client-settings/marasi-app/", ""));
      const found = items.find((i) => i.key === key);
      if (!found) {
        const err = new Error("not found");
        err.code = "not_found";
        throw err;
      }
      return found;
    },
    async put(path, body) {
      calls.push({ method: "PUT", path, body });
      return { ok: true };
    },
    async del(path) {
      calls.push({ method: "DELETE", path });
    },
  };

  try {
    primeClientSettings(client);
    const settings = createClientSettings(client);
    const [excl, headers, highlights, queries, missing] = await Promise.all([
      settings.get("ledger.exclusion"),
      settings.get("editor.hidden_headers"),
      settings.list("ledger.highlight."),
      settings.list("ledger.saved_query."),
      settings.get("ledger.missing"),
    ]);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, "/client-settings/marasi-app");
    assert.deepEqual(excl.value, ["image/*"]);
    assert.deepEqual(headers.value, ["date"]);
    assert.deepEqual(highlights.map((i) => i.key), ["ledger.highlight.1"]);
    assert.deepEqual(queries.map((i) => i.key), ["ledger.saved_query.a"]);
    assert.equal(missing, null);

    // Writing invalidates the primed cache (even from another wrapper/bound client).
    await settings.set("ledger.exclusion", []);
    await settings.get("ledger.exclusion");
    assert.equal(calls.length, 3);
    assert.equal(calls[2].path, "/client-settings/marasi-app/ledger.exclusion");
  } finally {
    clearClientSettingsCache(client);
  }
});

test("seedClientSettings serves list and get from bootstrap items with zero HTTP calls", async () => {
  const calls = [];
  const client = {
    async get(path) {
      calls.push(path);
      return { items: [] };
    },
    async put(path) {
      calls.push(`PUT ${path}`);
      return {};
    },
    async del(path) {
      calls.push(`DEL ${path}`);
    },
  };

  try {
    seedClientSettings(client, [
      { key: "editor.hidden_headers", value: ["x-req-id"] },
      { key: "ledger.highlight.2", value: "SSRF" },
      { key: "extension.muted.rig-1", value: true },
    ]);
    const settings = createClientSettings(client);
    const [headers, highlights, muted, missing] = await Promise.all([
      settings.get("editor.hidden_headers"),
      settings.list("ledger.highlight."),
      settings.list("extension.muted."),
      settings.get("ledger.exclusion"),
    ]);

    assert.deepEqual(calls, []);
    assert.deepEqual(headers.value, ["x-req-id"]);
    assert.deepEqual(highlights.map((i) => [i.key, i.value]), [["ledger.highlight.2", "SSRF"]]);
    assert.deepEqual(muted.map((i) => i.key), ["extension.muted.rig-1"]);
    assert.equal(missing, null);
  } finally {
    clearClientSettingsCache(client);
  }
});
