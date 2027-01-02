// Live Rig contract loader and normalizer for Workshop autocomplete.
// Fetches GET /rigs/contract from the connected Marasi service, caches it per
// connection key, and falls back cleanly to the bundled definitions (locked to
// marasiLuaReference.json by definitions.test.js) when offline or unsupported.
import { snippetCompletion } from "@codemirror/autocomplete";
import { writable } from "svelte/store";
import { service } from "../service/index.js";
import { MARASI_API, TYPE_DEFINITIONS } from "./definitions.js";
import { EXTENSION_SNIPPETS } from "./snippets.js";

// Marasi's contract type names mapped to definitions.js's type keys.
export const CONTRACT_TYPE_NAMES = {
  req: "http.Request",
  res: "http.Response",
  cookie: "http.Cookie",
  header: "http.Header",
  url: "url.URL",
  regexp: "regexp.Regexp",
  scope: "scope.Scope",
  wsmsg: "websocket.Message",
  streammsg: "stream.Message",
  RequestBuilder: "RequestBuilder",
  documents: "documents",
  launchpad: "launchpad",
  logbook: "logbook",
  secrets: "secrets",
  settings: "settings",
  state: "state",
  streams: "streams",
  traffic: "traffic",
  waypoints: "waypoints",
  websocket: "websocket",
};

// Methods on `marasi` that exist only in the Routes VM when falling back offline.
const ROUTES_ONLY_MARASI = new Set(["documents", "traffic", "websocket", "streams", "logbook", "launchpad", "error"]);

const FALLBACK_PERMISSIONS = [
  { key: "hooks:read", category: "hooks", description: "Inspect traffic and annotate metadata/highlights in hooks." },
  { key: "hooks:write", category: "hooks", description: "Mutate, drop, or skip traffic in hooks." },
  { key: "traffic:read", category: "traffic", description: "Read stored traffic pairs, notes, and metadata." },
  { key: "traffic:write", category: "traffic", description: "Modify highlights, notes, and metadata on stored traffic." },
  { key: "logbook:read", category: "logbook", description: "Read findings and test cases." },
  { key: "logbook:write", category: "logbook", description: "Create, update, delete, and link findings and test cases." },
  { key: "launchpad:read", category: "launchpad", description: "Read launchpads and entries." },
  { key: "launchpad:write", category: "launchpad", description: "Create, modify, delete, and launch from launchpads." },
  { key: "scope:read", category: "scope", description: "Read project scope rules and check URLs." },
  { key: "scope:write", category: "scope", description: "Add, update, or remove rig-owned scope rules." },
  { key: "waypoints:read", category: "waypoints", description: "Inspect project waypoints, read the hosts text, and resolve waypoint destinations." },
  { key: "waypoints:write", category: "waypoints", description: "Add, update, remove, and replace project waypoints." },
  { key: "network", category: "network", description: "Send outbound HTTP requests via request_builder or launchpad." },
  { key: "ui:navigate", category: "ui", description: "Navigate Marasi App to a pair, finding, test case, launchpad, or query." },
];

const FALLBACK_ACTION_TARGETS = ["pair", "finding", "test_case", "project"];
const FALLBACK_SETTING_TYPES = ["text", "number", "boolean", "choice"];

const FALLBACK_MANIFEST_SCHEMA = {
  type: "object",
  required: ["id", "name", "version"],
  properties: {
    id: { type: "string", description: "Author-qualified package ID in author/slug form." },
    name: { type: "string", description: "Human-readable rig name." },
    version: { type: "string", description: "Trimmed rig version string." },
    description: { type: "string", description: "Short summary of what the rig does." },
    author: { type: "string", description: "Author display name." },
    permissions: {
      type: "array",
      description: "Capabilities requested by the rig.",
      items: { type: "string", enum: FALLBACK_PERMISSIONS.map((p) => p.key) },
    },
    actions: {
      type: "array",
      description: "User-invocable rig actions mapped to routes.",
      items: {
        type: "object",
        required: ["id", "label", "on", "route"],
        properties: {
          id: { type: "string", description: "Unique action identifier." },
          label: { type: "string", description: "Menu label shown to the researcher." },
          on: { type: "string", enum: FALLBACK_ACTION_TARGETS, description: "Where the action appears." },
          route: { type: "string", description: "Exported route name in routes.lua." },
          confirm: { type: "boolean", description: "Ask before running this action." },
        },
      },
    },
    secrets: {
      type: "array",
      description: "API keys stored locally on the instance machine.",
      items: {
        type: "object",
        required: ["key", "label"],
        properties: {
          key: { type: "string", description: "Secret key read via marasi:secrets():get(key)." },
          label: { type: "string", description: "Display label for the secret." },
          description: { type: "string", description: "Help text for the researcher." },
          required: { type: "boolean", description: "Whether the rig needs this secret." },
        },
      },
    },
    settings: {
      type: "array",
      description: "Per-project settings read via marasi:settings():get(key).",
      items: {
        type: "object",
        required: ["key", "label", "type", "default"],
        properties: {
          key: { type: "string", description: "Setting key." },
          label: { type: "string", description: "Display label." },
          type: { type: "string", enum: FALLBACK_SETTING_TYPES, description: "Setting value type." },
          default: { type: ["string", "number", "boolean"], description: "Default value." },
          min: { type: "number", description: "Smallest value of a number setting." },
          max: { type: "number", description: "Largest value of a number setting." },
          choices: { type: "array", description: "Allowed values for a choice setting.", items: { type: "string" } },
        },
      },
    },
    clients: { type: "object", description: "Optional client-specific UI metadata (e.g. marasi-app)." },
    min_api_level: { type: "integer", description: "Minimum Marasi control API level required by the rig." },
  },
};

function cloneApiNode(node, path = []) {
  if (!node || typeof node !== "object") return node;
  const copy = { ...node };
  if (node.children) {
    copy.children = {};
    for (const [key, child] of Object.entries(node.children)) {
      const nextPath = [...path, key];
      const cloned = cloneApiNode(child, nextPath);
      if (!cloned.vm && path.length === 1 && path[0] === "marasi" && ROUTES_ONLY_MARASI.has(key)) {
        cloned.vm = "routes";
      } else if (!cloned.vm && cloned.type !== "namespace") {
        cloned.vm = "both";
      }
      copy.children[key] = cloned;
    }
  }
  return copy;
}

function cloneTypes(types) {
  const out = {};
  for (const [name, def] of Object.entries(types)) {
    const methods = {};
    for (const [m, info] of Object.entries(def.methods ?? {})) {
      methods[m] = { vm: "both", ...info };
    }
    out[name] = { ...def, methods };
  }
  return out;
}

// Parses a Marasi contract signature like "(s: string, prefix: string) -> boolean"
// into `{ args, argLabel, returnType }`.
function parseSignature(signature = "") {
  const trimmed = String(signature ?? "").trim();
  if (!trimmed) return { args: "()", argLabel: "()", returnType: "any" };
  const arrow = trimmed.indexOf("->");
  const paramPart = (arrow >= 0 ? trimmed.slice(0, arrow) : trimmed).trim();
  const returnPart = arrow >= 0 ? trimmed.slice(arrow + 2).trim() : "void";
  const inner = paramPart.startsWith("(") && paramPart.endsWith(")") ? paramPart.slice(1, -1).trim() : paramPart;
  if (!inner) {
    return { args: "()", argLabel: "()", returnType: returnPart || "void" };
  }
  const params = inner.split(",").map((p) => p.trim()).filter(Boolean);
  const snippetParams = params.map((p, i) => {
    const colon = p.indexOf(":");
    const rawName = (colon >= 0 ? p.slice(0, colon) : p).replace(/\?$/, "").trim() || `arg${i + 1}`;
    const rawType = colon >= 0 ? p.slice(colon + 1).trim() : "";
    const placeholder = `\${${i + 1}:${rawName}}`;
    if (rawType === "string" || rawType === "str") return `"${placeholder}"`;
    return placeholder;
  });
  return {
    args: `(${snippetParams.join(", ")})`,
    argLabel: paramPart,
    returnType: returnPart || "void",
  };
}

function permissionsOf(entry) {
  const perms = [];
  if (entry?.permission) perms.push(entry.permission);
  if (Array.isArray(entry?.permissions)) {
    for (const p of entry.permissions) if (p && !perms.includes(p)) perms.push(p);
  }
  return perms.join(", ");
}

function hookSnippetOf(h) {
  const bundled = EXTENSION_SNIPPETS.find((s) => s.label === h.name);
  if (bundled) return bundled;
  const parsed = parseSignature(h.signature);
  const paramNames = parsed.argLabel
    .replace(/^\(|\)$/g, "")
    .split(",")
    .map((p) => p.split(":")[0].replace(/\?$/, "").trim())
    .filter(Boolean);
  return snippetCompletion(`${h.name} = function(${paramNames.join(", ")})\n  \${1}\nend,`, {
    label: h.name,
    type: "function",
    detail: `${parsed.argLabel} -> hook`,
    info: h.summary || undefined,
    boost: 95,
  });
}

function resolveApiNode(root, parts) {
  let current = root;
  for (const part of parts) {
    if (!current.children) current.children = {};
    if (!current.children[part]) {
      current.children[part] = { type: "namespace", details: `${parts.join(".")} namespace.`, children: {} };
    }
    current = current.children[part];
  }
  return current;
}

function lookupBundled(pathParts) {
  let cur = MARASI_API;
  for (const part of pathParts) {
    if (cur?.[part]) cur = cur[part];
    else if (cur?.children?.[part]) cur = cur.children[part];
    else return null;
  }
  return cur;
}

/** Builds the offline fallback contract from bundled definitions. */
export function fallbackContract() {
  return {
    source: "fallback",
    apiLevel: 1,
    api: { marasi: cloneApiNode(MARASI_API.marasi, ["marasi"]) },
    types: cloneTypes(TYPE_DEFINITIONS),
    hooks: EXTENSION_SNIPPETS.map((s) => ({ name: s.label, snippet: s, vm: "hooks" })),
    permissions: FALLBACK_PERMISSIONS,
    actionTargets: FALLBACK_ACTION_TARGETS,
    settingTypes: FALLBACK_SETTING_TYPES,
    manifestSchema: FALLBACK_MANIFEST_SCHEMA,
    standard: [],
  };
}

/**
 * Hydrates a raw `GET /rigs/contract` response into the normalized contract
 * shape used by the Lua and `manifest.json` completion sources.
 */
export function hydrateContract(raw) {
  const base = fallbackContract();
  if (!raw || typeof raw !== "object") return base;

  const permissions = Array.isArray(raw.permissions) && raw.permissions.length ? raw.permissions : base.permissions;
  const actionTargets = Array.isArray(raw.action_targets) && raw.action_targets.length ? raw.action_targets : base.actionTargets;
  const settingTypes = Array.isArray(raw.setting_types) && raw.setting_types.length ? raw.setting_types : base.settingTypes;
  const manifestSchema = raw.manifest_schema && typeof raw.manifest_schema === "object" ? raw.manifest_schema : base.manifestSchema;

  // Hydrate Lua API libraries if present on the contract.
  let api = base.api;
  if (Array.isArray(raw.lua_api?.libraries) && raw.lua_api.libraries.length) {
    const marasiRoot = {
      type: "namespace",
      details: MARASI_API.marasi.details,
      children: {},
    };
    for (const lib of raw.lua_api.libraries) {
      if (!lib?.name) continue;
      const parts = lib.name.split(".").filter(Boolean);
      if (parts[0] !== "marasi") continue;
      const target = parts.length === 1 ? marasiRoot : resolveApiNode(marasiRoot, parts.slice(1));
      const bundledLib = lookupBundled(parts);
      if (bundledLib?.details) target.details = bundledLib.details;
      if (!target.children) target.children = {};

      for (const fn of lib.functions ?? []) {
        if (!fn?.name) continue;
        const bundledFn = bundledLib?.children?.[fn.name];
        const parsed = parseSignature(fn.signature);
        const isProp = bundledFn?.type === "property" || (fn.name === "null" && parts.length === 1);
        target.children[fn.name] = {
          type: isProp ? "property" : "method",
          args: bundledFn?.args ?? parsed.args,
          argLabel: bundledFn?.argLabel ?? parsed.argLabel,
          returnType: bundledFn?.returnType ?? (CONTRACT_TYPE_NAMES[parsed.returnType] ?? parsed.returnType),
          details: fn.summary || bundledFn?.details || "",
          vm: fn.vm || bundledFn?.vm || (parts.length === 1 && ROUTES_ONLY_MARASI.has(fn.name) ? "routes" : "both"),
          permission: permissionsOf(fn),
          effect: fn.effect || "",
        };
      }
    }
    api = { marasi: marasiRoot };
  }

  // Hydrate Lua types if present.
  let types = base.types;
  if (Array.isArray(raw.lua_api?.types) && raw.lua_api.types.length) {
    types = {};
    for (const t of raw.lua_api.types) {
      if (!t?.name) continue;
      const mapped = CONTRACT_TYPE_NAMES[t.name] ?? t.name;
      const bundledType = TYPE_DEFINITIONS[mapped];
      const methods = {};
      for (const m of t.methods ?? []) {
        if (!m?.name) continue;
        const bundledMethod = bundledType?.methods?.[m.name];
        const parsed = parseSignature(m.signature);
        methods[m.name] = {
          args: bundledMethod?.args ?? parsed.args,
          argLabel: bundledMethod?.argLabel ?? parsed.argLabel,
          returnType: bundledMethod?.returnType ?? (CONTRACT_TYPE_NAMES[parsed.returnType] ?? parsed.returnType),
          details: m.summary || bundledMethod?.details || "",
          vm: m.vm || bundledMethod?.vm || "both",
          permission: permissionsOf(m),
          effect: m.effect || "",
        };
      }
      types[mapped] = {
        ...(bundledType ?? {}),
        summary: t.summary || bundledType?.summary || "",
        methods,
      };
    }
  }

  // Hydrate hooks list.
  const hookList = Array.isArray(raw.lua_api?.hooks) && raw.lua_api.hooks.length
    ? raw.lua_api.hooks.map((h) => {
        const snippet = hookSnippetOf(h);
        return {
          name: h.name,
          signature: h.signature || "",
          summary: h.summary || snippet?.info || "",
          snippet,
          vm: h.vm || "hooks",
        };
      })
    : base.hooks;

  const standard = Array.isArray(raw.lua_api?.standard) ? raw.lua_api.standard : [];

  return {
    source: "live",
    apiLevel: raw.api_level ?? 1,
    api,
    types,
    hooks: hookList,
    permissions,
    actionTargets,
    settingTypes,
    manifestSchema,
    standard,
  };
}

/**
 * Creates a cached loader for `GET /rigs/contract` with offline fallback.
 * Concurrent calls for the same connection `key` share one in-flight request;
 * failures fall back to `fallback` without caching the error so a later retry
 * succeeds once the service is reachable.
 */
export function createContractLoader({ fetchContract, fallback = fallbackContract() } = {}) {
  let state = fallback;
  let loadedKey = null;
  let pendingKey = null;
  let pendingPromise = null;
  const store = writable(state);

  function set(next) {
    state = next;
    store.set(next);
  }

  async function load(key = "default") {
    if (loadedKey === key && state.source === "live") return state;
    if (pendingPromise && pendingKey === key) return pendingPromise;

    pendingKey = key;
    const promise = (async () => {
      try {
        const raw = await fetchContract?.();
        if (pendingKey !== key) return state;
        if (!raw || typeof raw !== "object") {
          set(fallback);
          return state;
        }
        const hydrated = hydrateContract(raw);
        loadedKey = key;
        set(hydrated);
        return state;
      } catch {
        if (pendingKey === key) {
          loadedKey = null;
          set(fallback);
        }
        return state;
      } finally {
        if (pendingPromise === promise) {
          pendingPromise = null;
          pendingKey = null;
        }
      }
    })();

    pendingPromise = promise;
    return promise;
  }

  function reset() {
    loadedKey = null;
    pendingKey = null;
    pendingPromise = null;
    set(fallback);
  }

  return {
    subscribe: store.subscribe,
    current: () => state,
    load,
    reset,
  };
}

/** App-wide contract loader backed by the connected Marasi service client. */
export const rigContract = createContractLoader({
  fetchContract: () => service.get("/rigs/contract"),
});
