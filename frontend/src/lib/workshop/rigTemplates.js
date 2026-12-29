// Starter templates and package ID validation for the Workshop `+ New Rig` modal.
// Package IDs match Marasi's `domain.ValidatePackageID` regex exactly, and all
// starter Lua code uses Marasi's colon-call syntax and pure module table exports
// so every template passes `POST /rigs/validate` cleanly.

/** Exact Marasi `domain.ValidatePackageID` regex. */
export const PACKAGE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}\/[a-z0-9][a-z0-9._-]{0,63}$/;

export const RIG_TEMPLATES = [
  {
    id: "minimal-lua",
    label: "Minimal Lua",
    description: "Hooks and a read-only status route, with no UI.",
    filesLabel: "manifest.json · hooks.lua · routes.lua",
  },
  {
    id: "full-interface",
    label: "Full Rig with Interface",
    description: "Lua hooks, routes, and a Marasi App Rig interface.",
    filesLabel: "manifest.json · hooks.lua · routes.lua · assets/web/index.html",
  },
  {
    id: "interface-only",
    label: "Interface only",
    description: "Marasi App UI calling the SDK directly, with no Lua backend.",
    filesLabel: "manifest.json · assets/web/index.html",
  },
];

/** Validates `id` against Marasi's `author/slug` package ID rules. Returns `""` when valid. */
export function validatePackageId(id) {
  const trimmed = String(id ?? "").trim();
  if (!trimmed) return "Package ID is required";
  if (!trimmed.includes("/")) return "Use author/slug format (e.g. local/my-rig)";
  if (!PACKAGE_ID_PATTERN.test(trimmed)) {
    return "Lowercase letters, digits, and hyphens in author/slug (slug may include . and _)";
  }
  return "";
}

function slugify(name) {
  const slug = String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return slug || "my-rig";
}

/** Suggests a valid, non-colliding `author/slug` package ID from a human rig name. */
export function suggestPackageId(name, { author = "local", existingPackageIds = [] } = {}) {
  const cleanAuthor =
    String(author ?? "local")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "local";
  const baseSlug = slugify(name);
  const taken = new Set(existingPackageIds.map((id) => String(id).toLowerCase()));
  const base = `${cleanAuthor}/${baseSlug}`;
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${cleanAuthor}/${baseSlug}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${cleanAuthor}/${baseSlug}-${Date.now()}`;
}

function escapeHtmlText(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function starterHooksLua() {
  return [
    "return {",
    "  request = function(req)",
    "    local path = req:url():path()",
    '    if marasi.strings:has_prefix(path, "/api/") then',
    '      marasi:state():incr("api_requests", 1)',
    '      local auth = req:headers():get("Authorization")',
    '      if auth and auth ~= "" then',
    '        marasi:state():incr("authed_requests", 1)',
    "      end",
    "    end",
    "  end,",
    "}",
    "",
  ].join("\n");
}

function starterRoutesLua() {
  return [
    "return {",
    "  status = {",
    '    description = "Return live counters collected by hooks.lua",',
    "    readonly = true,",
    "    handler = function(input)",
    "      return {",
    '        api_requests = marasi:state():get("api_requests") or 0,',
    '        authed_requests = marasi:state():get("authed_requests") or 0,',
    "      }",
    "    end,",
    "  },",
    "}",
    "",
  ].join("\n");
}

function starterFullInterfaceHtml(name) {
  const safeName = escapeHtmlText(name);
  return [
    "<!doctype html>",
    "<html>",
    "<head>",
    '  <meta charset="utf-8" />',
    `  <title>${safeName}</title>`,
    "  <style>",
    "    .stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.5rem; margin-bottom: 0.75rem; }",
    "    .stat { background: var(--m-panel); border: 1px solid var(--m-line); padding: 0.5rem 0.75rem; }",
    "    .stat-value { font-family: var(--m-mono); font-size: 1rem; font-weight: 700; margin-top: 0.25rem; }",
    "  </style>",
    "</head>",
    "<body>",
    '  <div class="m-page">',
    '    <div class="m-toolbar">',
    `      <h1>${safeName}</h1>`,
    '      <span class="m-grow"></span>',
    '      <button type="button" class="m-btn m-btn-primary" id="refresh">Refresh</button>',
    "    </div>",
    '    <div class="m-pane-body m-pad">',
    '      <div class="stats">',
    '        <div class="stat">',
    '          <div class="m-label">API Requests</div>',
    '          <div class="stat-value" id="apiCount">0</div>',
    "        </div>",
    '        <div class="stat">',
    '          <div class="m-label">Authenticated</div>',
    '          <div class="stat-value" id="authCount">0</div>',
    "        </div>",
    "      </div>",
    '      <p class="m-quiet" id="status">Ready.</p>',
    "    </div>",
    "  </div>",
    "  <script>",
    "    async function load() {",
    '      const status = document.getElementById("status");',
    "      try {",
    '        const data = await window.marasi.call("status", {});',
    '        document.getElementById("apiCount").textContent = String(data.api_requests ?? 0);',
    '        document.getElementById("authCount").textContent = String(data.authed_requests ?? 0);',
    '        status.textContent = "Updated " + new Date().toLocaleTimeString();',
    "      } catch (err) {",
    '        status.textContent = err?.message || "Could not load status";',
    "      }",
    "    }",
    '    document.getElementById("refresh").addEventListener("click", load);',
    "    window.marasi.ready().then(load);",
    "  </script>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

function starterInterfaceOnlyHtml(name) {
  const safeName = escapeHtmlText(name);
  return [
    "<!doctype html>",
    "<html>",
    "<head>",
    '  <meta charset="utf-8" />',
    `  <title>${safeName}</title>`,
    "</head>",
    "<body>",
    '  <div class="m-page">',
    '    <div class="m-toolbar">',
    `      <h1>${safeName}</h1>`,
    '      <span class="m-grow"></span>',
    '      <button type="button" class="m-btn m-btn-primary" id="refresh">Refresh</button>',
    "    </div>",
    '    <div class="m-pane-body">',
    '      <table class="m-table" role="grid">',
    "        <thead>",
    '          <tr><th>#</th><th>Method</th><th class="m-fill">Path</th><th>Status</th></tr>',
    "        </thead>",
    '        <tbody id="rows"></tbody>',
    "      </table>",
    "    </div>",
    "  </div>",
    "  <script>",
    "    async function load() {",
    "      const page = await window.marasi.traffic.list({ limit: 25 });",
    '      const tbody = document.getElementById("rows");',
    '      tbody.innerHTML = "";',
    "      for (const item of page.items ?? []) {",
    '        const tr = document.createElement("tr");',
    "        for (const [text, cls] of [",
    '          [String(item.number ?? ""), "m-num"],',
    '          [item.method ?? "", ""],',
    '          [item.path ?? "", "m-fill"],',
    '          [String(item.status_code ?? ""), "m-num"],',
    "        ]) {",
    '          const td = document.createElement("td");',
    "          if (cls) td.className = cls;",
    "          td.textContent = text;",
    "          tr.appendChild(td);",
    "        }",
    "        tbody.appendChild(tr);",
    "      }",
    "    }",
    '    document.getElementById("refresh").addEventListener("click", load);',
    "    window.marasi.ready().then(load);",
    "  </script>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/**
 * Builds the `files` map and metadata for creating a new Rig from one of the
 * 3 starter templates (`"minimal-lua"`, `"full-interface"`, `"interface-only"`).
 */
export function buildNewRigFiles({
  template = "minimal-lua",
  name,
  packageId,
  description = "",
}) {
  const cleanName = String(name ?? "").trim() || "New Rig";
  const cleanPackageId = String(packageId ?? "").trim() || suggestPackageId(cleanName);
  const author = cleanPackageId.split("/")[0] || "local";
  const cleanDesc = String(description ?? "").trim();
  const hasInterface = template === "full-interface" || template === "interface-only";

  const manifest = {
    id: cleanPackageId,
    name: cleanName,
    version: "0.1.0",
    author,
    ...(cleanDesc ? { description: cleanDesc } : {}),
    permissions:
      template === "interface-only"
        ? ["traffic:read"]
        : ["hooks:read", "traffic:read"],
    min_api_level: 1,
    ...(hasInterface
      ? {
          clients: {
            "marasi-app": {
              ui: "assets/web/index.html",
              sdk: 1,
              styles: true,
              background: false,
              rail: {
                label: cleanName.slice(0, 16),
                icon: "wrench",
              },
            },
          },
        }
      : {}),
  };

  const files = {
    "manifest.json": JSON.stringify(manifest, null, 2) + "\n",
  };

  if (template !== "interface-only") {
    files["hooks.lua"] = starterHooksLua();
    files["routes.lua"] = starterRoutesLua();
  }

  if (template === "full-interface") {
    files["assets/web/index.html"] = starterFullInterfaceHtml(cleanName);
  } else if (template === "interface-only") {
    files["assets/web/index.html"] = starterInterfaceOnlyHtml(cleanName);
  }

  return {
    manifest,
    files,
    hasInterface,
    initialFile: template === "interface-only" ? "assets/web/index.html" : "hooks.lua",
  };
}
