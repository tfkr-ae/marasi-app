import { autocompletion, snippet, snippetCompletion } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { rigContract } from "./contract.js";
import { CHECKPOINT_API, CHECKPOINT_TYPES, MARASI_API, TYPE_DEFINITIONS } from "./definitions.js";
import { createInterfaceCompletionSource } from "./interfaceSource.js";
import { createManifestCompletionSource } from "./manifestSource.js";
import { CHECKPOINT_SNIPPETS, EXTENSION_SNIPPETS } from "./snippets.js";

export { createContractLoader, fallbackContract, hydrateContract, rigContract } from "./contract.js";
export { createInterfaceCompletionSource, SDK_CLASSES, SDK_METHODS, SDK_VARS } from "./interfaceSource.js";
export { createManifestCompletionSource, RAIL_ICON_NAMES } from "./manifestSource.js";
export { autocompleteTheme } from "./theme.js";

function getMarasiDefinition(path, api = MARASI_API) {
    const parts = path.split(/[\.:]/).filter(Boolean);
    let current = api;
    for (const part of parts) {
        if (current[part]) {
            current = current[part];
        } else if (current.children && current.children[part]) {
            current = current.children[part];
        } else {
            return null;
        }
    }
    return current;
}

function lastSeparator(text) {
    let balance = 0;
    let inQuote = false;
    for (let i = text.length - 1; i >= 0; i--) {
        const char = text[i];
        if (char === '"' || char === "'") {
            inQuote = !inQuote;
            continue;
        }
        if (inQuote) continue;
        if (char === ")") balance++;
        else if (char === "(") balance--;
        if (balance === 0 && (char === ":" || char === ".")) return i;
    }
    return -1;
}

function resolveType(expression, api = MARASI_API, types = TYPE_DEFINITIONS) {
    expression = expression.trim();
    if (!expression) return null;

    if (expression.endsWith("]")) {
        let balance = 0;
        let openIndex = -1;
        for (let i = expression.length - 1; i >= 0; i--) {
            if (expression[i] === "]") balance++;
            if (expression[i] === "[") balance--;
            if (balance === 0) {
                openIndex = i;
                break;
            }
        }

        if (openIndex > 0) {
            const rootExpr = expression.slice(0, openIndex);
            const rootType = resolveType(rootExpr, api, types);

            if (rootType && rootType.startsWith("[]")) {
                return rootType.slice(2);
            }
            if (rootType === "table") return "any";
        }
    }

    const separatorIndex = lastSeparator(expression);

    if (separatorIndex > 0) {
        const rootExpr = expression.slice(0, separatorIndex);
        const callPart = expression.slice(separatorIndex + 1);
        const methodName = callPart.split("(")[0].trim();

        let parentType = resolveType(rootExpr, api, types);

        if (!parentType && rootExpr.startsWith("marasi")) {
            const def = getMarasiDefinition(rootExpr, api);
            if (def && def.children && def.children[methodName]) {
                const childDef = def.children[methodName];
                if (childDef.returnType) return childDef.returnType;
            }
        }

        if (parentType) {
            const typeDef = types[parentType];
            if (typeDef) {
                if (typeDef.methods && typeDef.methods[methodName]) {
                    return typeDef.methods[methodName].returnType;
                }
                if (typeDef.properties && typeDef.properties[methodName]) {
                    return typeDef.properties[methodName].type;
                }
            }
        }
        return null;
    }

    const lower = expression.toLowerCase();

    if (lower === "req" || lower.endsWith("request") || lower.endsWith("req")) return "http.Request";
    if (lower === "res" || lower.endsWith("response") || lower.endsWith("res")) return "http.Response";
    if (lower.endsWith("streammsg") || lower.endsWith("stream_msg") || lower.endsWith("streammessage") || lower.endsWith("stream_message")) return "stream.Message";
    if (lower === "message" || lower.endsWith("message") || lower === "msg" || lower.endsWith("wsmsg")) return "websocket.Message";
    if (lower === "url" || lower.endsWith("url")) return "url.URL";
    if (lower === "headers" || lower.endsWith("header") || lower.endsWith("headers")) return "http.Header";
    if (lower === "cookie" || lower.endsWith("cookie")) return "http.Cookie";
    if (lower === "builder" || lower.endsWith("builder") || lower.endsWith("requestbuilder")) return "RequestBuilder";
    if (lower === "scope" || lower.endsWith("scope")) return "scope.Scope";
    if (lower === "regexp" || lower.endsWith("regexp")) return "regexp.Regexp";

    for (const handle of ["documents", "launchpad", "logbook", "secrets", "settings", "state", "streams", "traffic", "waypoints", "websocket"]) {
        if (lower.endsWith(handle)) return handle;
    }

    return null;
}

// `repeat` is a Lua keyword, so it is called through an index, which takes
// the place of the "." or ":" already typed.
const applyRepeat = (view, completion, from, to) =>
    snippet('["repeat"]("${1:str}", ${2:count})')(view, completion, from - 1, to);

function vmAllows(entryVm, vm) {
    if (!vm || vm === "all") return true;
    if (!entryVm || entryVm === "both") return true;
    if (vm === "hooks") return entryVm === "hooks";
    if (vm === "routes" || vm === "bench") return entryVm === "routes";
    return true;
}

function signatureDetail(item) {
    if (item.argLabel && item.returnType) return `${item.argLabel} -> ${item.returnType}`;
    if (item.argLabel) return item.argLabel;
    return item.type === "namespace" ? "namespace" : (item.returnType || item.type || "");
}

function infoText(item) {
    if (!item.details && !item.permission) return undefined;
    if (item.permission && item.details && !item.details.includes(item.permission)) {
        return `${item.details}\nPermission: ${item.permission}`;
    }
    return item.details || (item.permission ? `Permission: ${item.permission}` : undefined);
}

// Completes what `getState()` returns: `{ api, types, snippets, vm }`.
const completionSource = (getState) => function complete(context) {
    let node = syntaxTree(context.state).resolveInner(context.pos, -1);
    if (node.name === "string" || node.name === "comment") {
        return null;
    }

    const word = context.matchBefore(/[a-zA-Z0-9_.:\[\]\(\)"',\s]+/);
    if (!word) return null;

    const rawText = word.text;

    let cleanStartIndex = 0;
    let balance = 0;
    let inQuote = false;

    for (let i = rawText.length - 1; i >= 0; i--) {
        const char = rawText[i];

        if (char === '"' || char === "'") { inQuote = !inQuote; continue; }
        if (inQuote) continue;

        if (char === ')') balance++;
        else if (char === ']') balance++;
        else if (char === '(') balance--;
        else if (char === '[') balance--;

        if (balance < 0 || (balance === 0 && (char === ',' || char === ' ' || char === '\t' || char === '\n'))) {
            cleanStartIndex = i + 1;
            break;
        }
    }

    const text = rawText.slice(cleanStartIndex).trim();
    const completionFrom = word.from + cleanStartIndex + (rawText.slice(cleanStartIndex).length - text.length);

    if (!text) return null;

    const { api, types, snippets: globals, vm = "all" } = getState();
    const separatorIndex = lastSeparator(text);

    if (separatorIndex === -1) {
        const snippets = globals.filter(s => s.label.startsWith(text));
        if (snippets.length) return { from: completionFrom, options: snippets };
        if (text.startsWith("mar")) return { from: completionFrom, options: [{ label: "marasi", type: "namespace", detail: "namespace" }] };
        return null;
    }

    const prefix = text.slice(0, separatorIndex);
    const separator = text[separatorIndex];
    const suffix = text.slice(separatorIndex + 1);

    const isMethodCall = separator === ":";
    const isPropertyAccess = separator === ".";

    const propCompletionFrom = completionFrom + separatorIndex + 1;
    const resolvedType = resolveType(prefix, api, types);

    if (resolvedType) {
        const typeDef = types[resolvedType];
        let options = [];

        if (typeDef && typeDef.methods && !isPropertyAccess) {
            const methodOptions = Object.entries(typeDef.methods)
                .filter(([name, data]) => name.startsWith(suffix) && vmAllows(data.vm, vm))
                .map(([name, data]) => {
                    return snippetCompletion(`${name}${data.args}`, {
                        label: name,
                        type: "function",
                        detail: signatureDetail(data),
                        info: infoText(data),
                        boost: 95
                    });
                });
            options = options.concat(methodOptions);
        }

        if (typeDef && typeDef.properties && isPropertyAccess) {
            const propOptions = Object.entries(typeDef.properties)
                .filter(([name, data]) => name.startsWith(suffix) && vmAllows(data.vm, vm))
                .map(([name, data]) => {
                    return {
                        label: name,
                        type: "property",
                        detail: data.type,
                        info: infoText(data),
                        boost: 95
                    };
                });
            options = options.concat(propOptions);
        }

        if (options.length > 0) {
            return { from: propCompletionFrom, options };
        }
    }

    if (prefix.startsWith("marasi")) {
        const children = getMarasiDefinition(prefix, api)?.children;
        if (!children) return null;

        const options = Object.keys(children)
            .filter((key) => key.startsWith(suffix) && vmAllows(children[key].vm, vm))
            .map((key) => {
                const item = children[key];
                const isMethod = item.type === "method";

                if (isPropertyAccess && isMethod) return null;
                if (isMethodCall && !isMethod) return null;

                if (key === "repeat") {
                    return { label: key, type: "function", detail: signatureDetail(item), info: infoText(item), apply: applyRepeat };
                }
                if (isMethod) {
                    return snippetCompletion(
                        `${key}${item.args}`,
                        {
                            label: key,
                            type: "function",
                            detail: signatureDetail(item),
                            info: infoText(item),
                            boost: 99
                        }
                    );
                } else {
                    return {
                        label: key,
                        type: item.type,
                        detail: signatureDetail(item),
                        info: infoText(item),
                        boost: 99
                    };
                }
            }).filter(Boolean);

        if (options.length > 0) return { from: propCompletionFrom, options };
    }

    return null;
};

/**
 * Creates a live contract-driven Lua completion source filtered by VM scope:
 * `"hooks"` (hooks.lua / Bench hook), `"routes"` (routes.lua), `"bench"`
 * (Bench script), or `"all"`.
 */
export function createLuaCompletionSource({ getContract = () => rigContract.current(), vm = "all" } = {}) {
    return completionSource(() => {
        const contract = getContract();
        const includeHooks = vm === "hooks" || vm === "all";
        const snippets = includeHooks
            ? (contract.hooks ?? []).map((h) => h.snippet).filter(Boolean)
            : [];
        return {
            api: contract.api,
            types: contract.types,
            snippets,
            vm,
        };
    });
}

/**
 * Returns a live `@codemirror/autocomplete` extension for a Workshop file:
 * `kind`: `"lua" | "manifest" | "html" | "css" | "js"`, `vm`: `"hooks" | "routes" | "bench" | "all"`.
 */
export function workshopAutocomplete({ kind = "lua", vm = "all", getContract = () => rigContract.current() } = {}) {
    let source = null;
    if (kind === "lua") source = createLuaCompletionSource({ getContract, vm });
    else if (kind === "manifest") source = createManifestCompletionSource({ getContract });
    else if (kind === "html" || kind === "css" || kind === "js") source = createInterfaceCompletionSource({ kind });
    if (!source) return [];
    return autocompletion({ override: [source], activateOnTyping: true });
}

/** Completes the API of packaged extensions. */
export const extensionCompletionSource = completionSource(() => ({ api: MARASI_API, types: TYPE_DEFINITIONS, snippets: EXTENSION_SNIPPETS, vm: "all" }));

/** Completes what Checkpoint's rules can use. */
export const checkpointCompletionSource = completionSource(() => ({ api: CHECKPOINT_API, types: CHECKPOINT_TYPES, snippets: CHECKPOINT_SNIPPETS, vm: "all" }));
