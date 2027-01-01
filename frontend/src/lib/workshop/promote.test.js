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

test("buildPromoteRigPayload detects waypoints:read and waypoints:write from snippet usage", () => {
  const readOnly = JSON.parse(
    buildPromoteRigPayload({
      name: "Resolve Target",
      kind: "script",
      code: `local target = marasi:waypoints():resolve("app.internal:443")\nreturn { target = target }`,
    }).files["manifest.json"],
  );
  assert.ok(readOnly.permissions.includes("waypoints:read"));
  assert.ok(!readOnly.permissions.includes("waypoints:write"));

  const writeOnly = JSON.parse(
    buildPromoteRigPayload({
      name: "Sync Waypoints",
      kind: "script",
      code: `return marasi:waypoints():set_text("10.0.0.5 app.internal\\n")`,
    }).files["manifest.json"],
  );
  assert.ok(writeOnly.permissions.includes("waypoints:write"));
  assert.ok(!writeOnly.permissions.includes("waypoints:read"));

  const readWrite = JSON.parse(
    buildPromoteRigPayload({
      name: "Toggle Waypoint",
      kind: "script",
      code: `local wp = marasi:waypoints()\nlocal cur = wp:list()\nwp:add("api.internal", "10.0.0.6")\nreturn cur`,
    }).files["manifest.json"],
  );
  assert.ok(readWrite.permissions.includes("waypoints:read"));
  assert.ok(readWrite.permissions.includes("waypoints:write"));

  const hookRead = JSON.parse(
    buildPromoteRigPayload({
      name: "Tag Waypoint",
      kind: "hook",
      code: `return {\n  request = function(req)\n    local dest = marasi:waypoints():resolve(req:host())\n    if dest then req:metadata().dest = dest end\n  end,\n}`,
    }).files["manifest.json"],
  );
  assert.deepEqual(hookRead.permissions, ["hooks:write", "network", "waypoints:read"]);

  // Unrelated :add / :update calls on other objects must not grant waypoints:write.
  const readWithOtherWrites = JSON.parse(
    buildPromoteRigPayload({
      name: "Read Waypoints With Header Add",
      kind: "script",
      code: [
        `local dest = marasi:waypoints():resolve("app.internal:443")`,
        `req:headers():add("X-Dest", dest or "")`,
        `marasi:state():update("last", dest)`,
        `return { dest = dest }`,
      ].join("\n"),
    }).files["manifest.json"],
  );
  assert.ok(readWithOtherWrites.permissions.includes("waypoints:read"));
  assert.ok(!readWithOtherWrites.permissions.includes("waypoints:write"));

  // Unrelated :list calls on other objects must not grant waypoints:read.
  const writeWithTrafficList = JSON.parse(
    buildPromoteRigPayload({
      name: "Write Waypoints After Traffic List",
      kind: "script",
      code: [
        `local page = marasi:traffic():list({ limit = 5 })`,
        `marasi:waypoints():set_text("10.0.0.5 app.internal\\n")`,
        `return { seen = #page.items }`,
      ].join("\n"),
    }).files["manifest.json"],
  );
  assert.ok(writeWithTrafficList.permissions.includes("waypoints:write"));
  assert.ok(!writeWithTrafficList.permissions.includes("waypoints:read"));

  // Reference to marasi:waypoints() with no recognized method falls back to waypoints:read.
  const bareRef = JSON.parse(
    buildPromoteRigPayload({
      name: "Bare Waypoint Handle",
      kind: "script",
      code: `local wp = marasi:waypoints()\nreturn { ok = wp ~= nil }`,
    }).files["manifest.json"],
  );
  assert.ok(bareRef.permissions.includes("waypoints:read"));
  assert.ok(!bareRef.permissions.includes("waypoints:write"));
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
