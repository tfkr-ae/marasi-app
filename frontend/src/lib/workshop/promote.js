// Pure helpers for Bench starter snippets and promoting a Bench snippet into
// a packaged Marasi Rig installed via JSON POST /rigs.

/** Converts a snippet name into a valid lowercase slug for a rig package ID. */
export function slugifyRigName(name) {
  const slug = String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "");
  return slug || "bench-rig";
}

function uniquePackageId(baseSlug, existingPackageIds = []) {
  const taken = new Set(existingPackageIds.map((id) => String(id).toLowerCase()));
  const base = `workshop/${baseSlug}`;
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `workshop/${baseSlug}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `workshop/${baseSlug}-${Date.now()}`;
}

const WAYPOINT_READ_METHODS = new Set(["list", "text", "resolve"]);
const WAYPOINT_WRITE_METHODS = new Set(["add", "update", "remove", "set_text"]);

function detectWaypointPermissions(text) {
  if (!/\bmarasi\s*:\s*waypoints\b/.test(text)) return [];
  let hasRead = false;
  let hasWrite = false;

  const recordMethod = (method) => {
    if (WAYPOINT_READ_METHODS.has(method)) hasRead = true;
    else if (WAYPOINT_WRITE_METHODS.has(method)) hasWrite = true;
  };

  // Direct calls: marasi:waypoints():<method>(...)
  const directRe = /\bmarasi\s*:\s*waypoints\s*\(\s*\)\s*:\s*(add|update|remove|set_text|list|text|resolve)\s*\(/g;
  for (const match of text.matchAll(directRe)) {
    recordMethod(match[1]);
  }

  // Calls through variables assigned from marasi:waypoints():
  // `local wp = marasi:waypoints()` or `wp = marasi:waypoints()`
  const aliases = new Set();
  const assignRe = /(?:^|[^\w.])(?:local\s+)?([A-Za-z_]\w*)\s*=\s*marasi\s*:\s*waypoints\s*\(\s*\)(?!\s*[:.])/g;
  for (const match of text.matchAll(assignRe)) {
    aliases.add(match[1]);
  }
  for (const name of aliases) {
    const aliasRe = new RegExp(`\\b${name}\\s*:\\s*(add|update|remove|set_text|list|text|resolve)\\s*\\(`, "g");
    for (const match of text.matchAll(aliasRe)) {
      recordMethod(match[1]);
    }
  }

  const perms = [];
  if (hasRead || !hasWrite) perms.push("waypoints:read");
  if (hasWrite) perms.push("waypoints:write");
  return perms;
}

function scriptPermissions(code) {
  const text = String(code ?? "");
  const perms = new Set(["traffic:read", "network"]);
  if (/marasi:traffic\b/.test(text) && /:(?:set_|delete_|highlight|note|metadata)/.test(text)) {
    perms.add("traffic:write");
  }
  if (/marasi:logbook\b/.test(text)) {
    perms.add("logbook:read");
    if (/:(?:create_|update_|delete_|link_|unlink_)/.test(text)) perms.add("logbook:write");
  }
  if (/marasi:launchpad\b/.test(text)) {
    perms.add("launchpad:read");
    if (/:(?:create_|update_|delete_|launch|link_|unlink_)/.test(text)) perms.add("launchpad:write");
  }
  if (/marasi:scope\b/.test(text)) {
    perms.add("scope:read");
    if (/:(?:add_|update_|delete_|set_)/.test(text)) perms.add("scope:write");
  }
  for (const perm of detectWaypointPermissions(text)) perms.add(perm);
  return [...perms];
}

function hookPermissions(code) {
  const perms = ["hooks:write", "network"];
  if (/marasi:waypoints\b/.test(String(code ?? ""))) perms.push("waypoints:read");
  return perms;
}

function indentLuaBody(code) {
  const lines = String(code ?? "").split(/\r?\n/);
  return lines.map((line) => (line.length ? `  ${line}` : "")).join("\n");
}

/**
 * Builds the `files` map and metadata to promote a Bench snippet into a Rig
 * installed via `POST /rigs` (`approve: true`, `files: {...}`).
 *
 * - Hook snippets become `hooks.lua` with `["hooks:write", "network"]`.
 * - Script snippets become `routes.lua` exposing a `run` route + a `project`
 *   Rig action in `manifest.json`.
 */
export function buildPromoteRigPayload(snippet, { existingPackageIds = [] } = {}) {
  const name = String(snippet?.name ?? "").trim() || "Bench Rig";
  const isHook = snippet?.kind === "hook";
  const code = String(snippet?.code ?? "");
  const packageId = uniquePackageId(slugifyRigName(name), existingPackageIds);

  const manifest = {
    id: packageId,
    name,
    version: "0.1.0",
    author: "Workshop",
    description: `Promoted from Bench ${isHook ? "hook" : "script"} snippet`,
    permissions: isHook ? hookPermissions(code) : scriptPermissions(code),
    actions: isHook
      ? []
      : [
          {
            id: "run",
            label: name,
            on: "project",
            route: "run",
          },
        ],
    min_api_level: 1,
  };

  const files = {
    "manifest.json": JSON.stringify(manifest, null, 2) + "\n",
  };

  let mainFile;
  if (isHook) {
    mainFile = "hooks.lua";
    files["hooks.lua"] = code;
  } else {
    mainFile = "routes.lua";
    files["routes.lua"] =
      `local function run(input)\n${indentLuaBody(code)}\nend\n\nreturn {\n  run = {\n    description = ${JSON.stringify(name)},\n    handler = run,\n  },\n}\n`;
  }

  return {
    packageId,
    name,
    mainFile,
    files,
  };
}

/** Default Marasi Lua starter code for a new Bench snippet (`"script"` or `"hook"`). */
export function defaultSnippetCode(kind) {
  if (kind === "hook") {
    return [
      "return {",
      "  request = function(req)",
      "    local path = req:url():path()",
      "    if marasi.strings:has_prefix(path, \"/api/\") then",
      "      print(\"Intercepted \" .. req:method() .. \" \" .. path)",
      "    end",
      "  end,",
      "}",
      "",
    ].join("\n");
  }
  return [
    "local page = marasi:traffic():list({ limit = 20 })",
    "print(\"Checked \" .. tostring(#page.items) .. \" recent pairs\")",
    "return { count = #page.items }",
    "",
  ].join("\n");
}
