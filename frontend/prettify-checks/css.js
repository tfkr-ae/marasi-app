// css-parsing-tests and real style sheets: prettified CSS must have the same
// tokens, each spelt as it was. Whitespace is a token too, so it may only
// come or go where the grammar doesn't read it. @csstools/css-tokenizer is
// the reference; it reads any text, so cut and invalid CSS is compared too.
import fs from "node:fs";
import path from "node:path";
import { tokenize } from "@csstools/css-tokenizer";
import { changedGaps } from "./gaps.js";

const OPEN = new Set(["(-token", "[-token", "function-token", "{-token"]);
const CLOSER = { "(-token": ")-token", "function-token": ")-token", "[-token": "]-token", "{-token": "}-token" };
const EDGES = new Set(["{-token", "}-token", "semicolon-token", undefined]);

// Functions whose arguments are handed on as they are written.
const OPAQUE = new Set(["var", "env", "attr", "if", "inherit", "expression"]);
const isOpaque = (name) => OPAQUE.has(name.toLowerCase()) || name.startsWith("--");

const isDelim = (token, characters) => token?.type === "delim-token" && characters.includes(token.source);

/** The colon of the declaration these tokens are, or undefined. `*a:b`, an old hack, counts as one. */
function declarationColon(statement) {
	const [name, colon] = isDelim(statement[0], "*") ? statement.slice(1, 3) : statement;
	return name?.type === "ident-token" && !name.name.startsWith("--") && colon?.type === "colon-token" ? colon : undefined;
}

/**
 * The tokens of `text` that aren't whitespace, comments included, each with
 * the whitespace ahead of it (`gap`) and what may happen to that: nothing
 * (`fixed`), only another kind of whitespace, or anything (`free`). Where
 * there is none, some may be added ahead of the `spaceable`: after a
 * declaration's colon and commas and ahead of its `!`, and around a
 * selector's combinators.
 */
export function cssTokens(text) {
	const tokens = [];
	const open = []; // the closers of what is open
	let gap = "";
	let before; // the last token that isn't a comment
	let statement = []; // its tokens so far, without comments
	let afterCommas = []; // the tokens after its commas, comments included
	let inValueOf = []; // the tokens that are spaceable if the statement is a declaration
	let aroundCombinators = []; // and if it is a selector
	const names = []; // of the functions that are open, "" for other brackets
	let inValue = false; // of a custom property
	let sinceBefore = []; // the comments after `before`, whose gaps depend on what follows
	const settle = (type) => {
		for (const token of sinceBefore) if (EDGES.has(type) && !token.nested) token.free = true;
		sinceBefore = [];
	};
	for (const [type, source, , , parsed] of [...tokenize({ css: text }, { onParseError() {} }), ["end"]]) {
		if (type === "whitespace-token") {
			gap += source;
			continue;
		}
		if (type === "EOF-token") continue;
		const nested = open.some((closer) => closer !== "}-token") || (inValue && !(open.length === inValue.depth && type === "}-token"));
		const token = { type, source, name: parsed?.value, gap, nested, free: !nested && EDGES.has(before?.type), fixed: nested };
		gap = "";
		if (type === "end") token.type = undefined;
		tokens.push(token);
		sinceBefore.push(token);
		if (!nested && before?.type === "comma-token") afterCommas.push(token);
		const readable = names.some((name, i) => open[i] !== "}-token" ? isOpaque(name) : names.slice(0, i).some((_, j) => open[j] !== "}-token"));
		if (!readable && (before?.type === "comma-token" || (!nested && (isDelim(token, "!") || (before && before === declarationColon(statement)))))) inValueOf.push(token);
		if (!nested && (isDelim(token, ">+~") || isDelim(before, ">+~"))) aroundCombinators.push(token);
		if (type === "comment") continue;
		settle(token.type);
		before = token;
		if (type === "end") break;

		if (!nested && (type === "semicolon-token" || type === "{-token" || (type === "}-token" && open.length))) {
			// After the commas of a selector list, whitespace is free.
			if (type === "{-token" && statement[0]?.type !== "at-keyword-token") for (const part of afterCommas) part.free = true;
			if (type === "{-token" && statement[0]?.type !== "at-keyword-token") for (const part of aroundCombinators) part.spaceable = true;
			if (type !== "{-token" && open.length && declarationColon(statement)) for (const part of inValueOf) part.spaceable = true;
			statement = [];
			afterCommas = [];
			inValueOf = [];
			aroundCombinators = [];
			inValue = false;
		} else {
			statement.push(token);
			const [name, colon] = statement;
			if (statement.length === 2 && open.length && colon.type === "colon-token" && name.type === "ident-token" && name.name.startsWith("--")) inValue = { depth: open.length };
		}
		if (inValue && type === "semicolon-token" && open.length === inValue.depth) {
			inValue = false;
			statement = [];
			afterCommas = [];
			inValueOf = [];
			aroundCombinators = [];
		}
		if (type === open.at(-1)) {
			open.pop();
			names.pop();
		} else if (OPEN.has(type)) {
			open.push(CLOSER[type]);
			names.push(type === "function-token" ? token.name : "");
		}
	}
	return tokens;
}

/** What differs between a style sheet and its prettified form, or null. */
export function cssDifference(text, pretty) {
	const before = cssTokens(text);
	const after = cssTokens(pretty);
	for (let i = 0; i < before.length; i++) {
		const [was, now] = [before[i], after[i]];
		if (was.type !== now?.type || was.source !== now.source) return `token ${i} was ${JSON.stringify(was.source)}, now ${JSON.stringify(now?.source)}`;
		if (was.free || was.gap === now.gap || (was.spaceable && !was.gap)) continue;
		if (was.fixed || !was.gap || !now.gap) return `the whitespace ahead of token ${i} (${was.source}) was ${JSON.stringify(was.gap)}, now ${JSON.stringify(now.gap)}`;
	}
	return after.length > before.length ? "there are more tokens" : null;
}

export function checkFormat(text, format, differenceOf) {
	const pretty = format(text);
	if (!changedGaps(text, pretty)) return "more than whitespace changed";
	return differenceOf(text, pretty) ?? (format(pretty) === pretty ? null : "prettifying again changes it");
}

export function checkCuts(text, format, cuts, differenceOf) {
	const failures = [];
	for (let n = 0; n <= cuts; n++) {
		const at = n ? Math.floor((text.length * n) / (cuts + 1)) : text.length;
		const difference = checkFormat(text.slice(0, at), format, differenceOf);
		if (difference) failures.push({ encoding: n ? `cut at ${at}` : "whole", difference });
	}
	return { lines: format(text).split("\n").length, failures };
}

/**
 * Runs the inputs of css-parsing-tests in `dir` through `format`: as a style
 * sheet, as the inside of a rule and as a declaration's value.
 */
export function checkCssSuite(dir, format) {
	const result = { files: 0, unread: 0, unchanged: 0, failures: [] };
	for (const file of fs.readdirSync(dir).filter((name) => name.endsWith(".json"))) {
		const pairs = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
		for (let i = 0; i < pairs.length; i += 2) {
			const input = pairs[i].css_bytes ?? pairs[i];
			for (const text of [input, `a{${input}}b{c:d}`, `a{b:${input}}c{d:e}`]) {
				result.files++;
				let invalid = false;
				tokenize({ css: text }, { onParseError: () => (invalid = true) });
				if (invalid) result.unread++;
				let difference;
				try {
					if (format(text) === text) result.unchanged++;
					difference = checkFormat(text, format, cssDifference);
				} catch (error) {
					difference = `the formatter failed: ${error.message}`;
				}
				if (difference) result.failures.push({ file, encoding: JSON.stringify(text), difference });
			}
		}
	}
	return result;
}

/** Runs one style sheet through `format`, whole and cut at `cuts` places spread over it. */
export function checkStyleSheet(text, format, cuts) {
	return checkCuts(text, format, cuts, cssDifference);
}
