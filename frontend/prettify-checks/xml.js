// The W3C XML Conformance Test Suite and real files: prettified XML must have
// the same tree. Whitespace may differ in two places only: outside the root
// element, and between the tags, comments and instructions directly inside an
// element that holds an element and no text, CDATA or entity reference. It
// may not when that element, or one it is in, has text of its own beside its
// elements or xml:space="preserve". Everywhere else each character counts.
// libxml2 is the reference parser.
import fs from "node:fs";
import path from "node:path";
import { ParseOption, XmlCData, XmlComment, XmlDocument, XmlElement, XmlText } from "libxml2-wasm";
import { changedGaps } from "./gaps.js";

const isSpace = (text) => !/[^ \t\r\n]/.test(text);

// The reference doesn't say which attributes come from the document type.
const attributes = (element) => element.attrs.map((attr) => `${attr.prefix}:${attr.name}{${attr.namespaceUri}}=${JSON.stringify(attr.value)}`).sort();

/** The tree of `text` as a list of strings, without the whitespace that may differ. Throws when it isn't well formed. */
export function readXml(text) {
	const doc = XmlDocument.fromString(text, { option: ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_HUGE | ParseOption.XML_PARSE_DTDATTR });
	try {
		const items = [];
		const visit = (node, fixed) => {
			if (node instanceof XmlText) items.push(`text ${JSON.stringify(node.content)}`);
			else if (node instanceof XmlCData) items.push(`CDATA ${JSON.stringify(node.content)}`);
			else if (node instanceof XmlComment) items.push(`comment ${JSON.stringify(node.content)}`);
			else if (!(node instanceof XmlElement)) items.push(`${node.constructor.name} ${node.name ?? ""} ${JSON.stringify(node.content)}`);
			else {
				const attrs = attributes(node);
				items.push(`<${node.prefix}:${node.name}{${node.namespaceUri}} ${attrs.join(" ")}>`);
				const children = [];
				for (let child = node.firstChild; child; child = child.next) children.push(child);
				const isBlank = (child) => child instanceof XmlText && isSpace(child.content);
				const holdsText = children.some((child) => !isBlank(child) && (child instanceof XmlText || child instanceof XmlCData || child.constructor.name === "XmlEntityReference"));
				const mixed = holdsText || !children.some((child) => child instanceof XmlElement);
				const keeps = fixed || mixed || attrs.some((attr) => /^xml:space\{.*="preserve"$/.test(attr));
				for (const child of children) if (keeps || !isBlank(child)) visit(child, keeps);
				items.push("end");
			}
		};
		// The document type has no neighbours of its own, so start from the root.
		const nodes = [doc.root];
		for (let node = doc.root.prev; node; node = node.prev) nodes.unshift(node);
		for (let node = doc.root.next; node; node = node.next) nodes.push(node);
		for (const node of nodes) visit(node, false);
		return items;
	} finally {
		doc.dispose();
	}
}

/** What differs between XML, as `readXml` reads it, and its prettified form, or null. */
export function xmlDifference(before, pretty) {
	let after;
	try {
		after = readXml(pretty);
	} catch (error) {
		return `now unreadable: ${error.message.trim()}`;
	}
	const at = before.findIndex((item, i) => item !== after[i]);
	if (at >= 0) return `node ${at} was ${before[at].slice(0, 120)}, now ${after[at]?.slice(0, 120)}`;
	return after.length > before.length ? "there are more nodes" : null;
}

/** What differs that shows without the reference parser, for XML it can't read, or null. */
function textDifference(text, pretty, format) {
	const gaps = changedGaps(text, pretty);
	if (!gaps) return "more than whitespace changed";
	for (const { from, to } of gaps) {
		if ((from > 0 && text[from - 1] !== ">") || (to < text.length && text[to] !== "<")) return `whitespace changed inside ${JSON.stringify(text.slice(Math.max(0, from - 20), to + 20))}`;
	}
	return format(pretty) === pretty ? null : "prettifying again changes it";
}

const MARKUP = /<!--[^]*?-->|<!\[CDATA\[[^]*?\]\]>|<\?[^]*?\?>|<(?<end>\/)?(?<name>[^\s/>!?]+)(?:"[^"]*"|'[^']*'|[^"'>])*?(?<empty>\/)?>/g;

/** The end tags that would complete well-formed XML cut short at `at`, or null when the cut is inside markup. */
function missingEnds(text, at) {
	const open = [];
	for (const { index, 0: markup, groups } of text.matchAll(MARKUP)) {
		if (index >= at) break;
		if (index + markup.length > at) return null;
		if (groups.end) open.pop();
		else if (groups.name && !groups.empty) open.push(groups.name);
	}
	return open.reverse().map((name) => `</${name}>`).join("");
}

/** What a cut at `at` makes `format` do wrong, or null. */
function cutDifference(text, at, format) {
	const cut = text.slice(0, at);
	const pretty = format(cut);
	const difference = textDifference(cut, pretty, format);
	const ends = difference || /<!DOCTYPE/.test(text) ? null : missingEnds(text, at);
	if (!ends) return difference;
	let before;
	try {
		before = readXml(cut + ends);
	} catch {
		return null; // inside an entity reference
	}
	return xmlDifference(before, pretty + ends);
}

/** A file's text, in the encoding its first bytes or its declaration name. */
function decode(bytes) {
	const [a, b] = bytes;
	const declared = bytes.subarray(0, 200).toString("latin1").match(/^<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)/)?.[1];
	const encoding = a === 0xfe && b === 0xff ? "utf-16be" : (a === 0xff && b === 0xfe) || (a === 0x3c && b === 0) ? "utf-16le" : a === 0 && b === 0x3c ? "utf-16be" : declared;
	try {
		return new TextDecoder(encoding).decode(bytes);
	} catch {
		return new TextDecoder("latin1").decode(bytes);
	}
}

// The text is read decoded, so what it says of its encoding no longer holds.
const readable = (text) => text.replace(/^(<\?xml[^>]*?)\s+encoding\s*=\s*(["'])[^"']*\2/, "$1");

/** Runs one text through `format`: a list of what is wrong, and whether the reference parser could read it. */
function check(text, format) {
	const failures = [];
	const pretty = format(text);
	const difference = textDifference(text, pretty, format);
	if (difference) failures.push(difference);
	let before = null;
	let reason;
	try {
		before = readXml(text);
	} catch (error) {
		reason = error.message.trim().split("\n")[0].replace(/(['"]).*?\1|\b\d+\b/g, "…");
		let now = true;
		try {
			readXml(pretty);
		} catch {
			now = false;
		}
		if (now) failures.push("couldn't be read, now can");
	}
	const changed = before && xmlDifference(before, pretty);
	if (changed) failures.push(changed);
	return { failures, read: !!before, reason, unchanged: pretty === text };
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

/** The files the suite's descriptions say aren't well formed, or that aren't documents of their own. */
function notDocuments(files) {
	const found = new Set();
	for (const file of files.filter((name) => name.endsWith(".xml"))) {
		for (const [test] of fs.readFileSync(file, "latin1").matchAll(/<TEST\s[^>]*>/g)) {
			if (/TYPE\s*=\s*["'](?:not-wf|error)/.test(test)) found.add(path.resolve(path.dirname(file), test.match(/URI\s*=\s*["']([^"']*)/)[1]));
		}
	}
	return found;
}

/** Runs the XML suite in `dir` through `format`. */
export function checkXmlSuite(dir, format) {
	const result = { files: 0, unread: 0, unchanged: 0, failures: [], cuts: 0, reasons: new Map() };
	const files = walk(dir);
	const invalid = notDocuments(files);
	for (const file of files) {
		if (!/\.(xml|ent|xhtml|svg)$/i.test(file)) continue;
		result.files++;
		const text = readable(decode(fs.readFileSync(file)));
		const fail = (encoding, difference) => result.failures.push({ file: path.relative(dir, file), encoding, difference });
		try {
			const { failures, read, reason: error, unchanged } = check(text, format);
			for (const difference of failures) fail("whole", difference);
			if (!read) {
				result.unread++;
				const reason = invalid.has(file) ? "meant not to be well formed" : /[\\/](?:not-wf|error)[\\/]/.test(file) || !/\.xml$/.test(file) ? "parts of other files" : /^<\?xml[^>]*1\.1/.test(text) ? "XML 1.1" : `valid or nearly, but: ${error}`;
				result.reasons.set(reason, (result.reasons.get(reason) ?? 0) + 1);
			}
			if (unchanged) result.unchanged++;
			for (const part of read ? [0.31, 0.62, 0.93] : []) {
				const at = Math.floor(text.length * part);
				result.cuts++;
				const difference = cutDifference(text, at, format);
				if (difference) fail(`cut at ${at}`, difference);
			}
		} catch (error) {
			fail("whole", `the check failed: ${error.message}`);
		}
	}
	return result;
}

/** Runs one real file through `format`, whole and cut at `cuts` places spread over it. */
export function checkXmlFile(text, format, cuts) {
	const { failures, read } = check(text, format);
	const all = failures.map((difference) => ({ encoding: "whole", difference }));
	if (!read) all.push({ encoding: "whole", difference: "the reference parser can't read it" });
	for (let n = 1; n <= cuts; n++) {
		const at = Math.floor((text.length * n) / (cuts + 1));
		const difference = cutDifference(text, at, format);
		if (difference) all.push({ encoding: `cut at ${at}`, difference });
	}
	return { lines: format(text).split("\n").length, failures: all };
}
