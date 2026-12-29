// Contract-driven CodeMirror autocomplete source for a rig's `manifest.json`.
// Hydrates keys, descriptions, and enum values from `GET /rigs/contract`'s
// `manifest_schema`, `permissions`, `action_targets`, and `setting_types`,
// plus Marasi App's `clients["marasi-app"]` interface schema.
import { snippetCompletion } from "@codemirror/autocomplete";
import { rigContract } from "./contract.js";

// Valid Lucide icon names supported by `lib/extensions/interface/icons.js`.
export const RAIL_ICON_NAMES = [
  "activity", "archive", "bell", "book", "bookmark", "bot", "braces", "bug",
  "chart-bar", "chart-line", "clipboard", "clock", "cloud", "code", "cookie",
  "cpu", "crosshair", "database", "eye", "file", "file-text", "filter",
  "fingerprint", "flask-conical", "folder", "gauge", "git-branch", "globe",
  "hash", "highlighter", "image", "key", "layers", "link", "list", "list-checks",
  "lock", "mail", "map", "message-square", "microscope", "network", "notebook",
  "pencil", "play", "plug", "puzzle", "radar", "regex", "replace", "route",
  "scan", "search", "server", "shield", "shield-alert", "shield-check",
  "sparkles", "star", "table", "tag", "target", "terminal", "timer", "user",
  "users", "webhook", "workflow", "wrench", "zap",
];

// Schema for `clients["marasi-app"]` (checked by `lib/extensions/interface/manifest.js`).
const MARASI_APP_CLIENT_SCHEMA = {
  type: "object",
  properties: {
    "marasi-app": {
      type: "object",
      description: "Marasi App Rig interface configuration.",
      properties: {
        ui: { type: "string", description: "HTML entry file under assets/ (e.g. assets/index.html)." },
        sdk: { type: "integer", description: "SDK version (1)." },
        styles: { type: "boolean", description: "Include Marasi App styles (default true)." },
        background: { type: "boolean", description: "Start hidden with the project (default false)." },
        rail: {
          type: "object",
          description: "App rail tile appearance.",
          properties: {
            label: { type: "string", description: "Short label for the rail tile." },
            icon: { type: "string", enum: RAIL_ICON_NAMES, description: "Lucide icon name for the rail tile." },
          },
        },
      },
    },
  },
};

/**
 * Walks JSON text before `pos` to determine the container path and whether the
 * cursor is in a property key or a value position (works on incomplete JSON).
 */
function jsonContextAt(doc, pos) {
  const stack = []; // { kind: "object" | "array", key: string | null, expect: "key" | "colon" | "value" | "comma" }
  let inString = false;
  let stringStart = -1;
  let escaped = false;
  let lastString = null;

  for (let i = 0; i < pos; i++) {
    const ch = doc[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        lastString = doc.slice(stringStart + 1, i);
        inString = false;
        const top = stack[stack.length - 1];
        if (top?.kind === "object" && top.expect === "key") {
          top.key = lastString;
          top.expect = "colon";
        } else if (top && top.expect === "value") {
          top.expect = "comma";
        }
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      stringStart = i;
      lastString = null;
      continue;
    }
    if (ch === "{") {
      stack.push({ kind: "object", key: null, expect: "key" });
      continue;
    }
    if (ch === "[") {
      stack.push({ kind: "array", key: null, expect: "value" });
      continue;
    }
    if (ch === "}" || ch === "]") {
      stack.pop();
      const top = stack[stack.length - 1];
      if (top && top.expect === "value") top.expect = "comma";
      continue;
    }
    if (ch === ":") {
      const top = stack[stack.length - 1];
      if (top?.kind === "object") top.expect = "value";
      continue;
    }
    if (ch === ",") {
      const top = stack[stack.length - 1];
      if (top?.kind === "object") {
        top.key = null;
        top.expect = "key";
      } else if (top?.kind === "array") {
        top.expect = "value";
      }
      continue;
    }
  }

  const top = stack[stack.length - 1];
  if (!top) return null;

  // Build path from enclosing containers (excluding the current key if we're still typing it).
  const path = [];
  for (let i = 0; i < stack.length; i++) {
    const frame = stack[i];
    if (frame.kind === "array") {
      path.push("[]");
    } else if (frame.key && (i < stack.length - 1 || top.expect === "value")) {
      path.push(frame.key);
    }
  }

  const mode = top.kind === "object" && top.expect === "key" ? "key" : top.expect === "value" ? "value" : null;
  if (!mode) return null;

  const prefix = inString ? doc.slice(stringStart + 1, pos) : "";
  const from = inString ? stringStart + 1 : pos;
  const hasClosingQuote = inString && doc[pos] === '"';

  return { path, mode, inString, prefix, from, hasClosingQuote };
}

function schemaAtPath(rootSchema, path) {
  let current = rootSchema;
  for (let i = 0; i < path.length; i++) {
    const seg = path[i];
    if (!current || typeof current !== "object") return null;
    if (seg === "[]") {
      current = current.items ?? null;
    } else if (seg === "clients" && i === 0) {
      current = MARASI_APP_CLIENT_SCHEMA;
    } else if (current.properties?.[seg]) {
      current = current.properties[seg];
    } else {
      return null;
    }
  }
  return current;
}

function typeLabel(schema) {
  if (!schema) return "";
  if (Array.isArray(schema.type)) return schema.type.join(" | ");
  return schema.type ?? "";
}

function keyOption(name, propSchema, { inString, hasClosingQuote }) {
  const type = typeLabel(propSchema);
  const detail = type || (propSchema?.enum ? "enum" : "");
  const info = propSchema?.description || undefined;

  if (inString) {
    // Cursor is already inside `"..."`: insert just the key name (and value scaffold if unclosed).
    if (hasClosingQuote) {
      return { label: name, type: "property", detail, info, apply: name };
    }
    const suffix =
      propSchema?.type === "array"
        ? '": [${1}]'
        : propSchema?.type === "object"
          ? '": {\n  ${1}\n}'
          : propSchema?.type === "boolean"
            ? '": ${1:true}'
            : propSchema?.type === "integer" || propSchema?.type === "number"
              ? '": ${1:1}'
              : '": "${1}"';
    return snippetCompletion(`${name}${suffix}`, { label: name, type: "property", detail, info });
  }

  return snippetCompletion(`"${name}": \${1}`, { label: name, type: "property", detail, info });
}

/**
 * Creates a CodeMirror completion source for `manifest.json` hydrated from the
 * active Rig contract (`getContract()`).
 */
export function createManifestCompletionSource({ getContract = () => rigContract.current() } = {}) {
  return function completeManifest(context) {
    const doc = context.state.doc.toString();
    const info = jsonContextAt(doc, context.pos);
    if (!info) return null;

    const contract = getContract();
    const rootSchema = contract?.manifestSchema;
    if (!rootSchema) return null;

    const target = schemaAtPath(rootSchema, info.path);
    if (!target) return null;

    const prefixLower = info.prefix.toLowerCase();

    if (info.mode === "key" && target.properties) {
      const options = Object.entries(target.properties)
        .filter(([key]) => key.toLowerCase().startsWith(prefixLower))
        .map(([key, propSchema]) => keyOption(key, propSchema, info));
      return options.length ? { from: info.from, options, validFor: /^[a-zA-Z0-9_-]*$/ } : null;
    }

    if (info.mode === "value") {
      // Enum string values (permissions, action targets, setting types, rail icons, etc.).
      let enumValues = Array.isArray(target.enum) ? target.enum : null;
      const permByKey = new Map((contract.permissions ?? []).map((p) => [p.key, p]));

      // Fallback to top-level contract catalogs if schema omitted enum arrays.
      if (!enumValues) {
        const joined = info.path.join(".");
        if (joined === "permissions.[]") enumValues = (contract.permissions ?? []).map((p) => p.key);
        else if (joined === "actions.[].on") enumValues = contract.actionTargets ?? [];
        else if (joined === "settings.[].type") enumValues = contract.settingTypes ?? [];
      }

      if (enumValues?.length) {
        const options = enumValues
          .filter((val) => String(val).toLowerCase().startsWith(prefixLower))
          .map((val) => {
            const perm = permByKey.get(val);
            const label = String(val);
            return {
              label,
              type: "enum",
              detail: perm?.category ?? typeLabel(target),
              info: perm?.description ?? perm?.summary ?? target.description ?? undefined,
              apply: info.inString ? label : `"${label}"`,
            };
          });
        return options.length ? { from: info.from, options, validFor: /^[a-zA-Z0-9_:-]*$/ } : null;
      }

      if (target.type === "boolean" && !info.inString) {
        const options = ["true", "false"]
          .filter((v) => v.startsWith(prefixLower))
          .map((v) => ({ label: v, type: "keyword", detail: "boolean" }));
        return options.length ? { from: info.from, options } : null;
      }
    }

    return null;
  };
}
