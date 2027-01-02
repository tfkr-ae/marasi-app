import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { EditorState } from "@codemirror/state";
import { StreamLanguage } from "@codemirror/language";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { CompletionContext } from "@codemirror/autocomplete";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { createContractLoader, fallbackContract, hydrateContract } from "./contract.js";
import { createLuaCompletionSource, workshopAutocomplete } from "./autocomplete.js";
import { createManifestCompletionSource, RAIL_ICON_NAMES } from "./manifestSource.js";
import { createInterfaceCompletionSource, SDK_CLASSES, SDK_METHODS } from "./interfaceSource.js";
import { autocompleteTheme } from "./theme.js";
import { createExtensionsApi } from "../../stores/extensionsApi.js";

function complete(source, text, extensions = [], pos = text.length) {
  const state = EditorState.create({ doc: text, extensions });
  const res = source(new CompletionContext(state, pos, true));
  return res?.options ?? [];
}

const labels = (source, text, extensions = [], pos = text.length) =>
  complete(source, text, extensions, pos).map((o) => o.label);

const LUA_EXT = [StreamLanguage.define(lua)];

// ---- Contract loader & offline fallback ----

test("contract loader falls back cleanly to bundled reference when offline or errored", async () => {
  let calls = 0;
  const loader = createContractLoader({
    fetchContract: async () => {
      calls++;
      throw new Error("offline");
    },
  });

  assert.equal(loader.current().source, "fallback");
  const hydrated = await loader.load("conn-1");
  assert.equal(calls, 1);
  assert.equal(hydrated.source, "fallback");
  assert.equal(loader.current().source, "fallback");
  assert.ok(hydrated.api.marasi.children.strings.children.has_prefix);
  assert.ok(hydrated.manifestSchema.properties.permissions);

  // Subsequent load retries after a failed fetch instead of caching the failure.
  await loader.load("conn-1");
  assert.equal(calls, 2);
});

test("contract loader hydrates live GET /rigs/contract, deduplicates in-flight loads, and invalidates on key change", async () => {
  let calls = 0;
  let release;
  const livePayload = {
    api_level: 1,
    permissions: [
      { key: "hooks:read", category: "hooks", summary: "Read traffic in hooks." },
      { key: "custom:future", category: "custom", summary: "Future server permission." },
    ],
    action_targets: ["pair", "project", "future_target"],
    setting_types: ["text", "boolean", "future_type"],
    hooks: ["request", "response"],
    manifest_schema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Package ID." },
        permissions: { type: "array", items: { type: "string", enum: ["hooks:read", "custom:future"] } },
        future_field: { type: "string", description: "Added by newer Marasi server." },
      },
    },
    lua_api: {
      hooks: [
        { name: "request", signature: "(request: req)", summary: "Called for each request.", vm: "hooks" },
      ],
      globals: [{ name: "print", signature: "(...)", summary: "Logs output.", vm: "both" }],
      libraries: [
        {
          name: "marasi",
          functions: [
            { name: "log", signature: "(message: string, level?: string)", summary: "Logs a message.", vm: "both" },
            { name: "documents", signature: "() -> documents", summary: "Documents API.", vm: "routes" },
            { name: "hook_only_fn", signature: "(x: string) -> boolean", summary: "Only in hooks VM.", vm: "hooks" },
            { name: "route_only_fn", signature: "(n: number) -> table", summary: "Only in routes VM.", vm: "routes" },
          ],
        },
        {
          name: "marasi.strings",
          functions: [
            { name: "has_prefix", signature: "(s: string, prefix: string) -> boolean", summary: "Prefix check.", vm: "both" },
          ],
        },
        {
          name: "marasi.future",
          functions: [
            { name: "probe", signature: "(target: string) -> boolean", summary: "Server-added helper.", vm: "both" },
          ],
        },
      ],
      types: [
        {
          name: "req",
          summary: "HTTP request",
          methods: [
            { name: "method", signature: "() -> string", summary: "HTTP method.", vm: "both" },
            { name: "drop", signature: "()", summary: "Drop request.", vm: "hooks" },
          ],
        },
      ],
      standard: [],
    },
  };

  const loader = createContractLoader({
    fetchContract: () => {
      calls++;
      return new Promise((resolve) => {
        release = () => resolve(livePayload);
      });
    },
  });

  // Two concurrent loads for the same key share one fetch.
  const p1 = loader.load("conn-a");
  const p2 = loader.load("conn-a");
  assert.equal(calls, 1);
  release();
  const [c1, c2] = await Promise.all([p1, p2]);
  assert.equal(c1, c2);
  assert.equal(c1.source, "live");
  assert.ok(c1.api.marasi.children.future.children.probe);

  // Cached hit for the same key makes no extra fetch.
  await loader.load("conn-a");
  assert.equal(calls, 1);

  // New connection key triggers a fresh fetch.
  const p3 = loader.load("conn-b");
  assert.equal(calls, 2);
  release();
  await p3;
});

test("extensionsApi.contract calls GET /rigs/contract", async () => {
  const seen = [];
  const client = {
    bind: () => ({
      get: async (path) => {
        seen.push(path);
        return { api_level: 1 };
      },
    }),
  };
  const api = createExtensionsApi(client);
  const res = await api.contract(api.bind());
  assert.deepEqual(seen, ["/rigs/contract"]);
  assert.deepEqual(res, { api_level: 1 });
});

// ---- VM-aware Lua completions ----

test("Lua completion filters by VM scope (hooks vs routes vs bench vs all) and preserves colon syntax", () => {
  const contract = fallbackContract();
  const getContract = () => contract;

  const hooksSource = createLuaCompletionSource({ getContract, vm: "hooks" });
  const routesSource = createLuaCompletionSource({ getContract, vm: "routes" });
  const benchSource = createLuaCompletionSource({ getContract, vm: "bench" });
  const allSource = createLuaCompletionSource({ getContract, vm: "all" });

  // Hooks VM: has hooks + both, excludes routes-only (`documents`, `traffic`, `logbook`, `launchpad`, `error`).
  const hooksMarasi = labels(hooksSource, "marasi:", LUA_EXT);
  assert.ok(hooksMarasi.includes("log"));
  assert.ok(hooksMarasi.includes("state"));
  assert.ok(hooksMarasi.includes("emit"));
  assert.ok(hooksMarasi.includes("waypoints"));
  assert.ok(!hooksMarasi.includes("documents"));
  assert.ok(!hooksMarasi.includes("traffic"));
  assert.ok(!hooksMarasi.includes("websocket"));
  assert.ok(!hooksMarasi.includes("streams"));
  assert.ok(!hooksMarasi.includes("logbook"));
  assert.ok(!hooksMarasi.includes("launchpad"));
  assert.ok(!hooksMarasi.includes("error"));
  assert.ok(labels(hooksSource, "req", LUA_EXT).includes("request"));
  assert.deepEqual(labels(hooksSource, "marasi:waypoints():", LUA_EXT).sort(), ["list", "resolve", "text"]);

  // Routes VM: has routes + both, excludes hook export snippets.
  const routesMarasi = labels(routesSource, "marasi:", LUA_EXT);
  assert.ok(routesMarasi.includes("documents"));
  assert.ok(routesMarasi.includes("traffic"));
  assert.ok(routesMarasi.includes("websocket"));
  assert.ok(routesMarasi.includes("streams"));
  assert.ok(routesMarasi.includes("logbook"));
  assert.ok(routesMarasi.includes("launchpad"));
  assert.ok(routesMarasi.includes("waypoints"));
  assert.ok(routesMarasi.includes("error"));
  assert.ok(routesMarasi.includes("log"));
  assert.ok(!labels(routesSource, "req", LUA_EXT).includes("request"));
  assert.deepEqual(labels(routesSource, "marasi:waypoints():", LUA_EXT).sort(), ["add", "list", "remove", "resolve", "set_text", "text", "update"]);
  assert.deepEqual(labels(routesSource, "marasi:websocket():", LUA_EXT).sort(), ["get", "get_by_request", "list", "message", "messages"]);
  assert.deepEqual(labels(routesSource, "marasi:streams():", LUA_EXT).sort(), ["message", "messages"]);

  // Bench VM: routes-like project APIs, no hook snippets.
  const benchMarasi = labels(benchSource, "marasi:", LUA_EXT);
  assert.ok(benchMarasi.includes("traffic"));
  assert.ok(benchMarasi.includes("websocket"));
  assert.ok(benchMarasi.includes("streams"));
  assert.ok(benchMarasi.includes("logbook"));
  assert.ok(benchMarasi.includes("launchpad"));
  assert.ok(benchMarasi.includes("waypoints"));
  assert.ok(!labels(benchSource, "req", LUA_EXT).includes("request"));
  assert.deepEqual(labels(benchSource, "marasi:waypoints():", LUA_EXT).sort(), ["add", "list", "remove", "resolve", "set_text", "text", "update"]);

  // Fallback manifest permissions include waypoints:read and waypoints:write.
  const fallbackManifestSource = createManifestCompletionSource({ getContract });
  const fallbackPerms = labels(fallbackManifestSource, '{\n  "permissions": [\n    "way', [json()]);
  assert.deepEqual(fallbackPerms.sort(), ["waypoints:read", "waypoints:write"]);

  // All VM: includes everything.
  assert.ok(labels(allSource, "marasi:", LUA_EXT).includes("documents"));
  assert.ok(labels(allSource, "req", LUA_EXT).includes("request"));

  // Colon-call vs dot-access syntax preserved (`marasi.strings:has_prefix`).
  assert.ok(labels(hooksSource, "marasi.", LUA_EXT).includes("strings"));
  assert.ok(!labels(hooksSource, "marasi.", LUA_EXT).includes("log"));
  assert.ok(labels(hooksSource, "marasi.strings:", LUA_EXT).includes("has_prefix"));
  assert.deepEqual(labels(hooksSource, "marasi.strings.", LUA_EXT), []);
  assert.ok(labels(routesSource, "marasi:documents():", LUA_EXT).includes("list"));
  assert.ok(labels(hooksSource, "req:headers():", LUA_EXT).includes("get"));
});

test("live contract hydration surfaces newly added server APIs, hooks, multi-permissions, and VM rules immediately", () => {
  const hydrated = hydrateContract({
    lua_api: {
      hooks: [
        { name: "request", signature: "(request: req)", summary: "Request hook", vm: "hooks" },
        { name: "on_future_event", signature: "(payload: table)", summary: "Future server hook", vm: "hooks" },
      ],
      libraries: [
        {
          name: "marasi",
          functions: [
            { name: "hook_special", signature: "() -> void", summary: "Hook only", vm: "hooks", permissions: ["hooks:write", "network"] },
            { name: "route_special", signature: "() -> table", summary: "Route only", vm: "routes" },
          ],
        },
        {
          name: "marasi.quantum",
          functions: [
            { name: "entangle", signature: "(a: string, b: string) -> string", summary: "Combine values", vm: "both" },
          ],
        },
      ],
      types: [],
    },
  });

  const hooksSource = createLuaCompletionSource({ getContract: () => hydrated, vm: "hooks" });
  const routesSource = createLuaCompletionSource({ getContract: () => hydrated, vm: "routes" });

  assert.ok(labels(hooksSource, "marasi:", LUA_EXT).includes("hook_special"));
  const hookSpecial = complete(hooksSource, "marasi:hook_", LUA_EXT).find((o) => o.label === "hook_special");
  assert.match(hookSpecial.info, /hooks:write, network/);
  assert.ok(labels(hooksSource, "on_fu", LUA_EXT).includes("on_future_event"));
  const futureHook = hydrated.hooks.find((h) => h.name === "on_future_event");
  assert.ok(futureHook?.snippet);
  assert.equal(futureHook.snippet.label, "on_future_event");
  // Fallback hook snippets must insert table-field syntax (`name = function(...) ... end,`), not legacy global functions.
  let insertedHook = "";
  const hookState = EditorState.create({ doc: "on_fu" });
  futureHook.snippet.apply(
    {
      state: hookState,
      dispatch: (spec) => {
        const next = spec?.state ?? hookState.update(spec).state;
        insertedHook = next.doc.toString();
      },
    },
    futureHook.snippet,
    0,
    5,
  );
  assert.match(insertedHook, /^on_future_event = function\(payload\)/);
  assert.match(insertedHook, /end,$/);
  assert.ok(!labels(hooksSource, "marasi:", LUA_EXT).includes("route_special"));
  assert.ok(labels(routesSource, "marasi:", LUA_EXT).includes("route_special"));
  assert.ok(!labels(routesSource, "marasi:", LUA_EXT).includes("hook_special"));
  assert.ok(labels(hooksSource, "marasi.", LUA_EXT).includes("quantum"));
  const entangle = complete(hooksSource, "marasi.quantum:ent", LUA_EXT).find((o) => o.label === "entangle");
  assert.ok(entangle);
  assert.match(entangle.detail, /string/);
});

// ---- manifest.json completions ----

test("manifest.json completions hydrate top-level keys, permissions, actions, settings, and clients.marasi-app", () => {
  const hydrated = hydrateContract({
    permissions: [
      { key: "hooks:read", category: "hooks", description: "Inspect traffic in hooks" },
      { key: "traffic:read", category: "traffic", description: "Read stored traffic" },
      { key: "future:cap", category: "custom", description: "Server capability" },
    ],
    action_targets: ["pair", "finding", "test_case", "project"],
    setting_types: ["text", "number", "boolean", "choice"],
    manifest_schema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Package ID" },
        name: { type: "string", description: "Rig name" },
        permissions: { type: "array", items: { type: "string", enum: ["hooks:read", "traffic:read", "future:cap"] } },
        actions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              label: { type: "string" },
              on: { type: "string", enum: ["pair", "finding", "test_case", "project"] },
              route: { type: "string" },
              confirm: { type: "boolean" },
            },
          },
        },
        settings: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string" },
              label: { type: "string" },
              type: { type: "string", enum: ["text", "number", "boolean", "choice"] },
              default: { type: ["string", "number", "boolean"] },
            },
          },
        },
        clients: { type: "object" },
        server_extra: { type: "boolean", description: "Added dynamically" },
      },
    },
  });

  const source = createManifestCompletionSource({ getContract: () => hydrated });
  const JSON_EXT = [json()];

  // Top-level keys include both standard and server-added fields.
  const topKeys = labels(source, '{\n  "se', JSON_EXT);
  assert.ok(topKeys.includes("settings"));
  assert.ok(topKeys.includes("server_extra"));

  // Permissions array values carry description info from GET /rigs/contract.
  const perms = complete(source, '{\n  "permissions": [\n    "fu', JSON_EXT);
  assert.deepEqual(perms.map((o) => o.label), ["future:cap"]);
  assert.equal(perms[0].info, "Server capability");
  assert.equal(perms[0].detail, "custom");
  const allPerms = labels(source, '{\n  "permissions": [\n    "', JSON_EXT);
  assert.ok(allPerms.includes("hooks:read"));
  assert.ok(allPerms.includes("traffic:read"));

  // Action item keys and `on` enum values.
  const actionKeys = labels(source, '{\n  "actions": [\n    {\n      "ro', JSON_EXT);
  assert.ok(actionKeys.includes("route"));
  const actionOn = labels(source, '{\n  "actions": [\n    {\n      "on": "p', JSON_EXT);
  assert.deepEqual(actionOn.sort(), ["pair", "project"]);

  // Settings item `type` enum values.
  const settingTypes = labels(source, '{\n  "settings": [\n    {\n      "type": "ch', JSON_EXT);
  assert.deepEqual(settingTypes, ["choice"]);

  // clients["marasi-app"] keys and rail.icon values.
  const clientKey = labels(source, '{\n  "clients": {\n    "mar', JSON_EXT);
  assert.deepEqual(clientKey, ["marasi-app"]);
  const appKeys = labels(source, '{\n  "clients": {\n    "marasi-app": {\n      "', JSON_EXT);
  assert.ok(appKeys.includes("ui"));
  assert.ok(appKeys.includes("sdk"));
  assert.ok(appKeys.includes("styles"));
  assert.ok(appKeys.includes("background"));
  assert.ok(appKeys.includes("editor"));
  assert.ok(appKeys.includes("rail"));
  const railIcons = labels(source, '{\n  "clients": {\n    "marasi-app": {\n      "rail": {\n        "icon": "shie', JSON_EXT);
  assert.ok(railIcons.includes("shield"));
  assert.ok(railIcons.includes("shield-check"));
});

// ---- Rig interface HTML / CSS / JS completions ----

test("Rig interface completions cover window.marasi.* SDK methods and .m-* CSS utility classes", () => {
  const htmlSource = createInterfaceCompletionSource({ kind: "html" });
  const cssSource = createInterfaceCompletionSource({ kind: "css" });
  const jsSource = createInterfaceCompletionSource({ kind: "js" });

  // HTML class="..." attribute completes .m-* classes (without leading dot).
  const btnClasses = labels(htmlSource, '<button class="m-btn', [html()]);
  assert.ok(btnClasses.includes("m-btn"));
  assert.ok(btnClasses.includes("m-btn-primary"));
  const secondClass = labels(htmlSource, '<button class="m-btn m-btn-p', [html()]);
  assert.deepEqual(secondClass, ["m-btn-primary"]);

  // HTML <script> completes window.marasi.* and marasi.* SDK namespaces and methods.
  const rootSdk = labels(htmlSource, "<script>\nwindow.marasi.", [html()]);
  assert.ok(rootSdk.includes("ready"));
  assert.ok(rootSdk.includes("call"));
  assert.ok(rootSdk.includes("store"));
  assert.ok(rootSdk.includes("ui"));
  assert.ok(rootSdk.includes("traffic"));

  const uiSdk = labels(htmlSource, "<script>\nmarasi.ui.", [html()]);
  assert.ok(uiSdk.includes("toast"));
  assert.ok(uiSdk.includes("open"));
  assert.ok(uiSdk.includes("open_file"));
  assert.ok(uiSdk.includes("confirm"));
  assert.ok(uiSdk.includes("on_back"));
  assert.ok(uiSdk.includes("prettify"));
  assert.ok(uiSdk.includes("create_editor"));
  assert.ok(uiSdk.includes("create_diff"));
  assert.ok(uiSdk.includes("theme"));
  assert.ok(uiSdk.includes("on_theme"));

  // Standalone JS file completes marasi.* too.
  const docSdk = labels(jsSource, "await marasi.documents.cr", [javascript()]);
  assert.ok(docSdk.includes("create"));
  assert.ok(docSdk.includes("create_attachment"));
  const wpSdk = labels(jsSource, "await marasi.waypoints.", [javascript()]);
  assert.deepEqual(wpSdk.sort(), ["add", "list", "remove", "resolve", "set_text", "text", "update"]);
  const wsSdk = labels(jsSource, "await marasi.websocket.", [javascript()]);
  assert.deepEqual(wsSdk.sort(), ["get", "get_by_request", "list", "message", "messages", "on"]);
  const streamsSdk = labels(jsSource, "await marasi.streams.", [javascript()]);
  assert.deepEqual(streamsSdk.sort(), ["message", "messages", "on"]);

  // HTML <style> and standalone CSS complete .m-* selectors and --m-* variables.
  const styleClasses = labels(htmlSource, "<style>\n.m-pane", [html()]);
  assert.ok(styleClasses.includes(".m-pane"));
  assert.ok(styleClasses.includes(".m-pane-head"));

  const cssVars = labels(cssSource, ".card { background: var(--m-pa", [css()]);
  assert.ok(cssVars.includes("--m-page"));
  assert.ok(cssVars.includes("--m-panel"));
  const diffVars = labels(cssSource, ".add { background: var(--m-diff-", [css()]);
  assert.ok(diffVars.includes("--m-diff-add"));
  assert.ok(diffVars.includes("--m-diff-del"));
});

test("SDK_CLASSES matches every .m-* class in sdk/styles.css", () => {
  const styles = readFileSync(new URL("../extensions/interface/sdk/styles.css", import.meta.url), "utf8");
  const expected = [...new Set([...styles.matchAll(/\.(m-[\w-]+)/g)].map(([, name]) => name))].sort();
  const actual = Object.keys(SDK_CLASSES).sort();
  assert.deepEqual(actual, expected);
});

test("SDK_METHODS matches every member of Marasi.SDK in sdk/marasi.d.ts", () => {
  const dts = readFileSync(new URL("../extensions/interface/sdk/marasi.d.ts", import.meta.url), "utf8");
  const sourceFile = ts.createSourceFile("marasi.d.ts", dts, ts.ScriptTarget.Latest, true);
  const declared = new Map();
  sourceFile.forEachChild(function visit(node) {
    if (ts.isInterfaceDeclaration(node)) declared.set(node.name.text, node);
    else ts.forEachChild(node, visit);
  });
  const sdk = declared.get("SDK");
  const expected = [];
  for (const member of sdk.members) {
    const name = member.name.text;
    if (ts.isMethodSignature(member)) {
      expected.push(name);
    } else {
      const ns = declared.get(member.type.getText());
      for (const child of ns.members) expected.push(`${name}.${child.name.text}`);
    }
  }
  const actual = [];
  for (const [name, entry] of Object.entries(SDK_METHODS)) {
    if (entry.children) {
      for (const child of Object.keys(entry.children)) actual.push(`${name}.${child}`);
    } else {
      actual.push(name);
    }
  }
  assert.deepEqual(actual.sort(), expected.sort());
});

test("RAIL_ICON_NAMES matches every icon in interface/icons.js and workshopAutocomplete/theme build valid extensions", () => {
  const iconsSrc = readFileSync(new URL("../extensions/interface/icons.js", import.meta.url), "utf8");
  const block = iconsSrc.match(/const ICONS = \{([\s\S]*?)\};/)?.[1] ?? "";
  const expected = [...block.matchAll(/(?:"([\w-]+)"|(\b[a-z]+))\s*:/g)].map((m) => m[1] || m[2]).sort();
  assert.deepEqual([...RAIL_ICON_NAMES].sort(), expected);

  // Valid CodeMirror extensions construct cleanly.
  const state = EditorState.create({
    doc: "marasi:",
    extensions: [LUA_EXT, autocompleteTheme(true), autocompleteTheme(false), workshopAutocomplete({ kind: "lua", vm: "hooks" })],
  });
  assert.equal(state.doc.toString(), "marasi:");
});
