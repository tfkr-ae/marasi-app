// html5lib-tests and real pages: prettified HTML must have the same tree.
// Whitespace may differ in these places only:
//
// - At the edge of a line of the page: next to where a block-level element
//   (or the page) starts or ends. Between the two there can only be comments,
//   elements that show nothing, and the start or end of an inline element
//   that has a block-level element in it. An element like `<select>` with
//   blocks in it has edges on its inside, and is shown content on its outside.
// - Around the tokens of JavaScript, CSS and JSON in `<script>` and `<style>`,
//   which are compared as their own checks do.
//
// Everywhere else each character counts: between words and inline elements,
// in `<pre>` and its like, and in comments and attributes. parse5 is the
// reference parser; it reads any text, so cut and invalid HTML is compared too.
import fs from "node:fs";
import path from "node:path";
import { parse } from "parse5";
import { cssDifference } from "./css.js";
import { changedGaps } from "./gaps.js";
import { jsDifference, readJs } from "./js.js";

const names = (list) => new Set(list.split(" "));
const BLOCK = names(
	"html head body address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 header hgroup hr legend li listing main menu nav ol optgroup option p plaintext pre search section summary ul xmp table caption colgroup col thead tbody tfoot tr td th",
);
const HIDDEN = names("base link meta noframes script style title");
const INLINE_BLOCK = names("applet audio button canvas datalist marquee object select video");
const KEEPS_SPACE = names("listing plaintext pre textarea xmp iframe noembed");
const STYLE_KEEPS_SPACE = /white-space(?:-collapse)?\s*:\s*(?:pre|break|preserve)/i;
const HTML = "http://www.w3.org/1999/xhtml";

const attribute = (node, name) => node.attrs.find((attr) => attr.name === name)?.value;

/** The language of the script or style element `node`, or null when it is only text. */
function languageOf(node) {
	const type = (attribute(node, "type") || attribute(node, "language") || "").trim().toLowerCase();
	if (node.tagName === "style") return !type || type === "text/css" ? "css" : null;
	if (type === "module") return "module";
	if (!type || /(?:java|j|ecma|live)script/.test(type)) return "script";
	return /^(?:importmap|speculationrules|\S+[/+]json\b.*)$/.test(type) ? "json" : null;
}

/**
 * The tree of `text` as a list of strings, without the whitespace that may
 * differ, and the code of its scripts and styles as `{ language, code }`.
 */
export function readPage(text, scriptingEnabled = true) {
	const items = [];
	const codes = [];
	let atEdge = true;
	let waiting = []; // what came since the last thing shown, whose whitespace an edge drops

	const put = (item) => (atEdge ? items : waiting).push(item);
	const space = (run) => !atEdge && waiting.push({ run });
	const flush = () => {
		for (const item of waiting) items.push(typeof item === "string" ? item : `space ${JSON.stringify(item.run)}`);
		waiting = [];
	};
	const shown = (item) => {
		flush();
		atEdge = false;
		items.push(item);
	};
	const edge = () => {
		items.push(...waiting.filter((item) => typeof item === "string"));
		waiting = [];
		atEdge = true;
	};

	const holds = new Map(); // whether a block is inside each element, not counting those in inline blocks
	const holdsBlock = (node) => {
		if (!holds.has(node)) holds.set(node, (node.childNodes ?? []).some((child) => child.namespaceURI === HTML && (BLOCK.has(child.tagName) || (!INLINE_BLOCK.has(child.tagName) && holdsBlock(child)))));
		return holds.get(node);
	};
	const describe = (node) => `<${node.namespaceURI === HTML ? "" : `${node.namespaceURI} `}${node.tagName} ${node.attrs.map(({ prefix, name, value }) => `${prefix ? `${prefix}:` : ""}${name}=${JSON.stringify(value)}`).join(" ")}>`;

	const literal = (node) => {
		if (node.nodeName === "#text") return items.push(`text ${JSON.stringify(node.value)}`);
		if (node.nodeName === "#comment") return items.push(`comment ${JSON.stringify(node.data)}`);
		items.push(describe(node));
		for (const child of (node.content ?? node).childNodes) literal(child);
		items.push(`</${node.tagName}>`);
	};

	const visit = (node, parent) => {
		if (node.nodeName === "#text") {
			for (const part of node.value.split(/([ \t\n\r\f]+)/)) {
				if (!part) continue;
				if (/^[ \t\n\r\f]/.test(part)) space(part);
				else shown(`text ${JSON.stringify(part)}`);
			}
			return;
		}
		if (node.nodeName === "#comment") return put(`comment ${JSON.stringify(node.data)}`);
		if (node.nodeName === "#documentType") return put(`doctype ${JSON.stringify([node.name, node.publicId, node.systemId])}`);
		const name = node.tagName;
		const open = describe(node);
		const close = `</${name}>`;
		if (node.namespaceURI !== HTML) {
			flush();
			atEdge = false;
			return literal(node);
		}
		const isBlock = BLOCK.has(name);
		if (KEEPS_SPACE.has(name) || STYLE_KEEPS_SPACE.test(attribute(node, "style") ?? "")) {
			if (isBlock) edge();
			else flush();
			literal(node);
			atEdge = isBlock;
			return;
		}
		const inHead = name === "noscript" && parent.tagName === "head";
		if (inHead && !scriptingEnabled) {
			put(open);
			for (const child of node.childNodes) visit(child, node);
			return put(close);
		}
		if (HIDDEN.has(name) || inHead) {
			put(open);
			const code = node.childNodes.map((child) => child.value).join("");
			const language = name === "script" || name === "style" ? languageOf(node) : null;
			put(language ? `${language} ${code.replace(/[\t-\r ]+/g, "")}` : `text ${JSON.stringify(code)}`);
			if (language) codes.push({ language, code });
			return put(close);
		}
		if (name === "template") {
			// It shows nothing where it is; its content is laid out by itself.
			put(open);
			const outside = [atEdge, waiting];
			const at = items.length;
			[atEdge, waiting] = [true, []];
			for (const child of node.content.childNodes) visit(child, node);
			edge();
			[atEdge, waiting] = outside;
			put(items.splice(at).join("\n"));
			return put(close);
		}
		const inner = INLINE_BLOCK.has(name);
		if (isBlock) {
			edge();
			items.push(open);
		} else if (!holdsBlock(node)) shown(open);
		else if (inner) {
			shown(open);
			atEdge = true;
		} else put(open);
		for (const child of node.childNodes) visit(child, node);
		if (isBlock) {
			edge();
			items.push(close);
		} else if (!holdsBlock(node)) shown(close);
		else if (inner) {
			edge();
			shown(close);
		} else put(close);
	};
	const page = parse(text, { scriptingEnabled });
	items.push(page.mode);
	for (const node of page.childNodes) visit(node, page);
	edge();
	return { items, codes };
}

function codeDifference({ language, code }, pretty) {
	if (code === pretty) return null;
	if (language === "css") return cssDifference(code, pretty);
	if (language === "json") {
		try {
			return JSON.stringify(JSON.parse(code)) === JSON.stringify(JSON.parse(pretty)) ? null : "JSON has another value";
		} catch {
			return null;
		}
	}
	let before;
	try {
		before = readJs(code, language);
	} catch {
		return null; // the script is broken, or cut short
	}
	return jsDifference(before, pretty, language);
}

/** What differs between a page and its prettified form, or null. */
export function htmlDifference(text, pretty) {
	for (const scripting of [true, false]) {
		const before = readPage(text, scripting);
		const after = readPage(pretty, scripting);
		const at = before.items.findIndex((item, i) => item !== after.items[i]);
		if (at >= 0) return `node ${at}${scripting ? "" : ", without scripting,"} was ${before.items[at].slice(0, 200)}, now ${after.items[at]?.slice(0, 200)}`;
		if (after.items.length > before.items.length) return "there are more nodes";
		for (const [i, code] of scripting ? before.codes.entries() : []) {
			const difference = codeDifference(code, after.codes[i].code);
			if (difference) return `in ${code.language} ${i}: ${difference}`;
		}
	}
	return null;
}

function check(text, format) {
	const pretty = format(text);
	if (!changedGaps(text, pretty)) return "more than whitespace changed";
	return htmlDifference(text, pretty) ?? (format(pretty) === pretty ? null : "prettifying again changes it");
}

/** The inputs of html5lib-tests' tree construction and tokenizer tests, by file. */
export function htmlInputs(dir) {
	const inputs = [];
	const add = (folder, extension, read) => {
		for (const file of fs.readdirSync(path.join(dir, folder), { recursive: true })) {
			if (file.endsWith(extension)) inputs.push([`${folder}/${file}`, read(fs.readFileSync(path.join(dir, folder, file), "utf8"))]);
		}
	};
	add("tree-construction", ".dat", (source) => [...source.matchAll(/(?<=^|\n)#data\n([^]*?)\n#errors/g)].map(([, input]) => input));
	add("tokenizer", ".test", (source) => (JSON.parse(source).tests ?? []).map(({ input, doubleEscaped }) => (doubleEscaped ? JSON.parse(`"${input}"`) : input)));
	return inputs;
}

/** Runs the inputs of html5lib-tests in `dir` through `format`, whole and cut at every place. */
export function checkHtmlSuite(dir, format) {
	const result = { files: 0, unread: 0, unchanged: 0, failures: [], cuts: 0 };
	for (const [file, inputs] of htmlInputs(dir)) {
		for (const input of inputs) {
			// Also inside a page, where whitespace has more places to go.
			for (const text of [input, `<!doctype html><div><p>a</p>${input}<p>b</p>c</div>`]) {
				result.files++;
				let difference;
				try {
					if (format(text) === text) result.unchanged++;
					difference = check(text, format);
					const from = text === input ? 1 : 28;
					for (let at = from; at < Math.min(text.length, from + 300) && !difference; at++) {
						result.cuts++;
						difference = check(text.slice(0, at), format);
						if (difference) difference = `cut at ${at}: ${difference}`;
					}
				} catch (error) {
					difference = `the check failed: ${error.stack}`;
				}
				if (difference) result.failures.push({ file, encoding: JSON.stringify(text), difference });
			}
		}
	}
	return result;
}

/** Runs one page through `format`, whole and cut at `cuts` places spread over it. */
export function checkPage(text, format, cuts) {
	const failures = [];
	for (let n = 0; n <= cuts; n++) {
		const at = n ? Math.floor((text.length * n) / (cuts + 1)) : text.length;
		const difference = check(text.slice(0, at), format);
		if (difference) failures.push({ encoding: n ? `cut at ${at}` : "whole", difference });
	}
	return { lines: format(text).split("\n").length, failures };
}

/**
 * Runs the saved pages of the readability repo in `dir` through `format`, each
 * as it is and without the whitespace between its tags, as a minifier leaves
 * it, whole and cut at `cuts` places.
 */
export function checkPages(dir, format, cuts) {
	const root = path.join(dir, "test", "test-pages");
	const result = { files: 0, unread: 0, unchanged: 0, failures: [], cuts: 0 };
	for (const name of fs.readdirSync(root)) {
		const source = fs.readFileSync(path.join(root, name, "source.html"), "utf8");
		for (const [form, text] of [["", source], ["minified, ", source.replace(/>[ \t\n\r\f]+</g, "><")]]) {
			result.files++;
			result.cuts += cuts;
			const { failures } = checkPage(text, format, cuts);
			for (const { encoding, difference } of failures) result.failures.push({ file: name, encoding: form + encoding, difference });
			if (format(text) === text) result.unchanged++;
		}
	}
	return result;
}
