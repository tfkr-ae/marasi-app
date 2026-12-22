// test262 and real bundles: prettified code must have the same syntax tree
// and comments, each spelt as it was. acorn is the reference parser.
import fs from "node:fs";
import path from "node:path";
import { parse } from "acorn";
import { changedGaps, changedRange } from "./gaps.js";

/** The tree and comments of `code`, read as a "script", "strict" script or "module". Throws when it isn't one. */
export function readJs(code, goal) {
	const comments = [];
	const tree = parse(code, {
		ecmaVersion: "latest",
		sourceType: goal === "module" ? "module" : "script",
		allowHashBang: true,
		onComment: (block, text, start, end) => comments.push({ text, start, end }),
		// Lets strict code be read without a directive in the text.
		...(goal === "strict" && { strict: true }),
	});
	return { tree, comments };
}

/** Where two syntax trees differ, or null. */
function treeDifference(a, b, at = "Program") {
	if (Object.is(a, b)) return null;
	if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return `${at} was ${String(a).slice(0, 60)}, now ${String(b).slice(0, 60)}`;
	if (a instanceof RegExp && b instanceof RegExp) return String(a) === String(b) ? null : `${at} was ${a}, now ${b}`;
	const keys = Object.keys(a);
	if (keys.length !== Object.keys(b).length) return `${at} was ${a.type ?? a.length}, now ${b.type ?? b.length}`;
	for (const key of keys) {
		if (key === "start" || key === "end") continue;
		const difference = treeDifference(a[key], b[key], typeof a.type === "string" ? `${a.type}.${key}` : `${at}[${key}]`);
		if (difference) return difference;
	}
	return null;
}

/** What differs between code, as `readJs` reads it, and its prettified form, or null. */
export function jsDifference(before, pretty, goal) {
	let after;
	try {
		after = readJs(pretty, goal);
	} catch (error) {
		return `now unreadable: ${error.message}`;
	}
	return (
		treeDifference(before.tree, after.tree) ??
		treeDifference(before.comments.map(({ text }) => text), after.comments.map(({ text }) => text), "comments")
	);
}

/** Where the strings, templates, regular expressions and comments are, in order, a template with all that is inside it. */
export function literalRanges({ tree, comments }) {
	const ranges = comments.map(({ start, end }) => [start, end]);
	const visit = (node) => {
		if (!node || typeof node !== "object" || node instanceof RegExp) return;
		if (node.type === "TemplateLiteral" || (node.type === "Literal" && (node.regex || typeof node.value === "string"))) {
			ranges.push([node.start, node.end]);
			return;
		}
		for (const key in node) visit(node[key]);
	};
	visit(tree);
	ranges.sort((a, b) => a[0] - b[0]);
	// A comment inside a template is part of it.
	let last = -1;
	return ranges.filter(([, end]) => end > last && ((last = end), true));
}

/** What a cut at `at` makes `format` do wrong, or null. `ranges` are the whole text's literals. */
export function cutDifference(text, ranges, at, format) {
	const cut = text.slice(0, at);
	const pretty = format(cut);
	const gaps = changedGaps(cut, pretty);
	if (!gaps) return "more than whitespace changed";
	const range = changedRange(cut, gaps, ranges);
	if (range) return `changed ${JSON.stringify(text.slice(range[0], Math.min(range[1], at)).slice(0, 80))}`;
	return format(pretty) === pretty ? null : "prettifying again changes it";
}

// Syntax test262 has tests for and acorn doesn't read, by the feature that names it.
const NOT_IN_ACORN = ["import-defer", "source-phase-imports", "decorators", "regexp-buffer-boundaries"];

/** From a test262 file's metadata: the goals it is read under, its features, and whether it is meant not to parse. */
export function metadataOf(source) {
	const meta = source.match(/\/\*---([^]*?)---\*\//)?.[1] ?? "";
	// A list is written `name: [a, b]` or with an item a line.
	const list = (name) => {
		const [, inline, items] = meta.match(new RegExp(`^${name}:[ \\t]*(?:\\[([^\\]]*)\\]|((?:\\s*^[ \\t]*- .*)+))`, "m")) ?? [];
		return (inline?.split(",") ?? items?.trim().split(/\s*^[ \t]*- /m) ?? []).map((item) => item.replace(/^- /, "").trim()).filter(Boolean);
	};
	const flags = list("flags");
	const goals = flags.includes("module") ? ["module"] : flags.includes("onlyStrict") ? ["strict"] : flags.includes("noStrict") || flags.includes("raw") ? ["script"] : ["script", "strict"];
	return { goals, features: list("features"), invalid: /^negative:[^]*?phase:\s*parse/m.test(meta) };
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

/** Runs test262 in `dir` through `format`, a formatter without the app's whitespace check. */
export function checkTest262(dir, format) {
	const root = path.join(dir, "test");
	const files = walk(root).filter((file) => file.endsWith(".js"));
	const result = { files: files.length, unread: 0, unchanged: 0, failures: [], reasons: new Map(), read: 0, cuts: 0 };
	for (const file of files) {
		const text = fs.readFileSync(file, "utf8");
		const name = path.relative(root, file);
		// A fixture is a module that tests import; it has no metadata.
		const isFixture = file.includes("_FIXTURE");
		const { goals, features, invalid } = isFixture ? { goals: ["module"], features: [], invalid: false } : metadataOf(text);
		const fail = (goal, difference) => result.failures.push({ file: name, encoding: goal, difference });
		let pretty;
		try {
			pretty = format(text);
			if (format(pretty) !== pretty) fail("any", "prettifying again changes it");
			if (!changedGaps(text, pretty)) fail("any", "more than whitespace changed");
		} catch (error) {
			fail("any", `the formatter failed: ${error.message}`);
			continue;
		}
		if (pretty === text) result.unchanged++;
		let ranges;
		for (const goal of goals) {
			let before;
			try {
				before = readJs(text, goal);
			} catch (error) {
				result.unread++;
				const missing = NOT_IN_ACORN.find((feature) => features.includes(feature));
				const reason = invalid ? "meant not to parse" : isFixture ? "fixtures, which say nothing of what they need" : missing ? `${missing}, which acorn doesn't have` : `${name}: ${error.message}`;
				result.reasons.set(reason, (result.reasons.get(reason) ?? 0) + 1);
				try {
					readJs(pretty, goal);
					fail(goal, "couldn't be read, now can");
				} catch {}
				continue;
			}
			result.read++;
			const difference = jsDifference(before, pretty, goal);
			if (difference) fail(goal, difference);
			ranges ??= literalRanges(before);
		}
		// Three places in each file; the bundles are cut at many more.
		for (const part of ranges ? [0.31, 0.62, 0.93] : []) {
			const at = Math.floor(text.length * part);
			result.cuts++;
			const difference = cutDifference(text, ranges, at, format);
			if (difference) fail(`cut at ${at}`, difference);
		}
	}
	return result;
}

/** Runs one bundle through `format`, whole and cut at `cuts` places spread over it. */
export function checkBundle(text, goal, format, cuts) {
	const failures = [];
	const before = readJs(text, goal);
	const pretty = format(text);
	const difference = jsDifference(before, pretty, goal) ?? (format(pretty) === pretty ? null : "prettifying again changes it");
	if (difference) failures.push({ encoding: goal, difference });
	const ranges = literalRanges(before);
	for (let n = 1; n <= cuts; n++) {
		const at = Math.floor((text.length * n) / (cuts + 1));
		const difference = cutDifference(text, ranges, at, format);
		if (difference) failures.push({ encoding: `cut at ${at}`, difference });
	}
	return { lines: pretty.split("\n").length, failures };
}
