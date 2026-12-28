import { snippet, snippetCompletion } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { CHECKPOINT_API, CHECKPOINT_TYPES, MARASI_API, TYPE_DEFINITIONS } from "./definitions.js";
import { CHECKPOINT_SNIPPETS, EXTENSION_SNIPPETS } from "./snippets.js";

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

function resolveType(expression) {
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
            const rootType = resolveType(rootExpr);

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

        let parentType = resolveType(rootExpr);

        if (!parentType && rootExpr.startsWith("marasi")) {
            const def = getMarasiDefinition(rootExpr);
            if (def && def.children && def.children[methodName]) {
                const childDef = def.children[methodName];
                if (childDef.returnType) return childDef.returnType;
            }
        }

        if (parentType) {
            const typeDef = TYPE_DEFINITIONS[parentType];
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

    for (const handle of ["documents", "launchpad", "logbook", "secrets", "settings", "state", "traffic"]) {
        if (lower.endsWith(handle)) return handle;
    }

    return null;
}

// `repeat` is a Lua keyword, so it is called through an index, which takes
// the place of the "." or ":" already typed.
const applyRepeat = (view, completion, from, to) =>
    snippet('["repeat"]("${1:str}", ${2:count})')(view, completion, from - 1, to);

// Completes what `api`, `types` and `snippets` list.
const completionSource = ({ api, types, snippets: globals }) => function complete(context) {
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

    const separatorIndex = lastSeparator(text);

    if (separatorIndex === -1) {
        const snippets = globals.filter(s => s.label.startsWith(text));
        if (snippets.length) return { from: completionFrom, options: snippets };
        if (text.startsWith("mar")) return { from: completionFrom, options: [{ label: "marasi", type: "namespace" }] };
        return null;
    }

    const prefix = text.slice(0, separatorIndex);
    const separator = text[separatorIndex];
    const suffix = text.slice(separatorIndex + 1);

    const isMethodCall = separator === ":";
    const isPropertyAccess = separator === ".";

    const propCompletionFrom = completionFrom + separatorIndex + 1;
    const resolvedType = resolveType(prefix);

    if (resolvedType) {
        const typeDef = types[resolvedType];
        let options = [];

        if (typeDef && typeDef.methods && !isPropertyAccess) {
            const methodOptions = Object.entries(typeDef.methods)
                .filter(([name]) => name.startsWith(suffix))
                .map(([name, data]) => {
                    return snippetCompletion(`${name}${data.args}`, {
                        label: name,
                        type: "function",
                        detail: `${data.argLabel} -> ${data.returnType} | ${data.details}`,
                        boost: 95
                    });
                });
            options = options.concat(methodOptions);
        }

        if (typeDef && typeDef.properties && isPropertyAccess) {
            const propOptions = Object.entries(typeDef.properties)
                .filter(([name]) => name.startsWith(suffix))
                .map(([name, data]) => {
                    return {
                        label: name,
                        type: "property",
                        detail: `${data.type} | ${data.details}`,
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
            .filter(key => key.startsWith(suffix))
            .map((key) => {
                const item = children[key];
                const isMethod = item.type === "method";

                if (isPropertyAccess && isMethod) return null;
                if (isMethodCall && !isMethod) return null;

                if (key === "repeat") {
                    return { label: key, type: "function", detail: `${item.argLabel} -> ${item.returnType} | ${item.details}`, apply: applyRepeat };
                }
                if (isMethod) {
                    return snippetCompletion(
                        `${key}${item.args}`,
                        {
                            label: key,
                            type: "function",
                            detail: `${item.argLabel} -> ${item.returnType} | ${item.details}`,
                            boost: 99
                        }
                    );
                } else {
                    return {
                        label: key,
                        type: item.type,
                        detail: item.details,
                        boost: 99
                    };
                }
            }).filter(Boolean);

        if (options.length > 0) return { from: propCompletionFrom, options };
    }

    return null;
};

/** Completes the API of packaged extensions. */
export const extensionCompletionSource = completionSource({ api: MARASI_API, types: TYPE_DEFINITIONS, snippets: EXTENSION_SNIPPETS });

/** Completes what Checkpoint's rules can use. */
export const checkpointCompletionSource = completionSource({ api: CHECKPOINT_API, types: CHECKPOINT_TYPES, snippets: CHECKPOINT_SNIPPETS });
