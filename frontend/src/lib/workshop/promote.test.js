import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPromoteRigPayload, defaultSnippetCode, slugifyRigName } from "./promote.js";

test("slugifyRigName produces valid lowercase hyphenated slugs", () => {
  assert.equal(slugifyRigName("JWT Header Stripper"), "jwt-header-stripper");
  assert.equal(slugifyRigName("  My_Weird!! Script 2  "), "my-weird-script-2");
  assert.equal(slugifyRigName("!!!"), "bench-rig");
  assert.equal(slugifyRigName(""), "bench-rig");
});

test("buildPromoteRigPayload converts a hook snippet into manifest.json + hooks.lua with hooks:write and network", () => {
  const code = `function processRequest(req)\n  req:headers():set("X-Bench", "1")\nend`;
  const result = buildPromoteRigPayload({
    name: "Inject Auth Header",
    kind: "hook",
    code,
  });

  assert.equal(result.packageId, "workshop/inject-auth-header");
  assert.equal(result.mainFile, "hooks.lua");
  assert.equal(result.files["hooks.lua"], code);
  assert.equal(result.files["routes.lua"], undefined);

  const manifest = JSON.parse(result.files["manifest.json"]);
  assert.equal(manifest.id, "workshop/inject-auth-header");
  assert.equal(manifest.name, "Inject Auth Header");
  assert.equal(manifest.version, "0.1.0");
  assert.deepEqual(manifest.permissions, ["hooks:write", "network"]);
  assert.deepEqual(manifest.actions, []);
});

test("buildPromoteRigPayload converts a script snippet into manifest.json + routes.lua + a project Rig action", () => {
  const code = `local pairs = marasi:traffic():list({ limit = 10 })\nreturn { count = #pairs }`;
  const result = buildPromoteRigPayload({
    name: "Count Traffic",
    kind: "script",
    code,
  });

  assert.equal(result.packageId, "workshop/count-traffic");
  assert.equal(result.mainFile, "routes.lua");
  assert.equal(result.files["hooks.lua"], undefined);
  assert.match(result.files["routes.lua"], /local function run\(input\)/);
  assert.match(result.files["routes.lua"], /marasi:traffic\(\):list/);
  assert.match(result.files["routes.lua"], /return\s*\{\s*run\s*=/);

  const manifest = JSON.parse(result.files["manifest.json"]);
  assert.equal(manifest.id, "workshop/count-traffic");
  assert.equal(manifest.name, "Count Traffic");
  assert.deepEqual(manifest.actions, [
    { id: "run", label: "Count Traffic", on: "project", route: "run" },
  ]);
  assert.ok(manifest.permissions.includes("traffic:read"));
  assert.ok(manifest.permissions.includes("network"));
});

test("buildPromoteRigPayload avoids package ID collisions with already installed rigs", () => {
  const result = buildPromoteRigPayload(
    { name: "Probe", kind: "script", code: "return { ok = true }" },
    { existingPackageIds: ["workshop/probe", "workshop/probe-2"] },
  );
  assert.equal(result.packageId, "workshop/probe-3");
  const manifest = JSON.parse(result.files["manifest.json"]);
  assert.equal(manifest.id, "workshop/probe-3");
});

test("defaultSnippetCode provides valid colon-call Marasi Lua starters for script and hook", () => {
  const script = defaultSnippetCode("script");
  const hook = defaultSnippetCode("hook");
  assert.match(script, /marasi:/);
  assert.match(hook, /return\s*\{[\s\S]*request\s*=\s*function\(req\)/);
  assert.doesNotMatch(hook, /function processRequest/);
  assert.match(hook, /req:url\(\):path\(\)/);
  assert.match(hook, /marasi\.strings:has_prefix/);
});
