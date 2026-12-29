import { test } from "node:test";
import assert from "node:assert/strict";
import { openableInterface } from "../extensions/interface/manifest.js";
import {
  RIG_TEMPLATES,
  buildNewRigFiles,
  suggestPackageId,
  validatePackageId,
} from "./rigTemplates.js";

test("validatePackageId enforces Marasi's author/slug rules", () => {
  assert.equal(validatePackageId("local/my-rig"), "");
  assert.equal(validatePackageId("alice/jwt_probe.v1"), "");
  assert.notEqual(validatePackageId(""), "");
  assert.notEqual(validatePackageId("no-slash"), "");
  assert.notEqual(validatePackageId("Upper/case"), "");
  assert.notEqual(validatePackageId("local/-bad"), "");
  assert.notEqual(validatePackageId("a/b/c"), "");
});

test("suggestPackageId derives a valid author/slug and avoids collisions", () => {
  assert.equal(suggestPackageId("Auth Header Inspector"), "local/auth-header-inspector");
  assert.equal(suggestPackageId("   "), "local/my-rig");
  assert.equal(
    suggestPackageId("Probe", { existingPackageIds: ["local/probe", "local/probe-2"] }),
    "local/probe-3",
  );
  assert.equal(suggestPackageId("Scanner", { author: "team" }), "team/scanner");
});

test("buildNewRigFiles builds valid Minimal Lua template using Marasi colon-call syntax", () => {
  assert.equal(RIG_TEMPLATES.length, 3);
  const built = buildNewRigFiles({
    template: "minimal-lua",
    name: "API Tagger",
    packageId: "local/api-tagger",
    description: "Tags API traffic",
  });

  assert.equal(built.hasInterface, false);
  assert.equal(built.initialFile, "hooks.lua");
  assert.equal(built.files["assets/web/index.html"], undefined);

  const manifest = JSON.parse(built.files["manifest.json"]);
  assert.equal(manifest.id, "local/api-tagger");
  assert.equal(manifest.name, "API Tagger");
  assert.equal(manifest.version, "0.1.0");
  assert.equal(manifest.description, "Tags API traffic");
  assert.equal(manifest.min_api_level, 1);

  // Hooks & routes export tables (not processRequest globals) and use colon-call syntax
  assert.match(built.files["hooks.lua"], /return\s*\{/);
  assert.match(built.files["hooks.lua"], /marasi\.strings:has_prefix\(/);
  assert.match(built.files["hooks.lua"], /req:url\(\):path\(\)/);
  assert.match(built.files["routes.lua"], /return\s*\{/);
  assert.match(built.files["routes.lua"], /marasi:state\(\):get\(/);
});

test("buildNewRigFiles builds Full Rig with Interface template with valid marasi-app client config", () => {
  const built = buildNewRigFiles({
    template: "full-interface",
    name: "Token Board",
    packageId: "local/token-board",
  });

  assert.equal(built.hasInterface, true);
  assert.equal(built.initialFile, "hooks.lua");
  assert.ok(built.files["hooks.lua"]);
  assert.ok(built.files["routes.lua"]);
  assert.ok(built.files["assets/web/index.html"]);

  const manifest = JSON.parse(built.files["manifest.json"]);
  const ui = openableInterface(manifest);
  assert.ok(ui, "expected valid openableInterface");
  assert.equal(ui.ui, "assets/web/index.html");
  assert.match(built.files["assets/web/index.html"], /window\.marasi/);
  assert.match(built.files["assets/web/index.html"], /m-page/);
});

test("buildNewRigFiles builds Interface only template without Lua entry files", () => {
  const built = buildNewRigFiles({
    template: "interface-only",
    name: "Traffic Viewer",
    packageId: "local/traffic-viewer",
  });

  assert.equal(built.hasInterface, true);
  assert.equal(built.initialFile, "assets/web/index.html");
  assert.equal(built.files["hooks.lua"], undefined);
  assert.equal(built.files["routes.lua"], undefined);
  assert.ok(built.files["assets/web/index.html"]);

  const manifest = JSON.parse(built.files["manifest.json"]);
  assert.ok(openableInterface(manifest));
  assert.deepEqual(manifest.permissions, ["traffic:read"]);
});
