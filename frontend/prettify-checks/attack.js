// Attacks what a text to send goes through (prettifyToSend, compact, their
// template jobs) with random and mutated messages, and compares what each
// receiver would read by readers that share nothing with the formatters.
//
//   node prettify-checks/attack.js [--rounds 20000] [--seed 1]
import { parseArgs } from "node:util";
import * as acorn from "acorn";
import { templateBody } from "../src/lib/armory/templateBody.js";
import { messageBody } from "../src/lib/httpHighlight.js";
import { templatePieces } from "../src/lib/httpHighlight/armoryMarkers.js";
import { compact, prettifyToSend } from "../src/lib/prettify/formatters.js";
import { compactTemplate, prettifyTemplate } from "../src/lib/prettify/template.js";
import { wouldChange } from "../src/lib/prettify/jobs.js";
import { htmlBody, xmlBody } from "../prettify-bench/bodies.js";
import { JS_BUNDLES, CSS_BUNDLES } from "./bundles.js";
import { cssDifference } from "./css.js";
import { htmlDifference, htmlInputs } from "./html.js";
import { jsDifference, readJs } from "./js.js";
import { SUITES, fetchSuite, packageFile } from "./suites.js";
import { readXml, xmlDifference } from "./xml.js";

const { values } = parseArgs({ options: { rounds: { type: "string", default: "20000" }, seed: { type: "string", default: "1" } } });
const ROUNDS = Number(values.rounds);
let seed = Number(values.seed);
const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
const pick = (list) => list[random(list.length)];
const some = (n, make) => Array.from({ length: random(n + 1) }, make);
const space = () => pick(["", "", "", " ", "  ", "\n", "\r\n", "\t", " \n  "]);

const failures = [];
const counts = {};
const count = (name) => (counts[name] = (counts[name] ?? 0) + 1);
function check(name, holds, detail) {
	count(name);
	if (!holds) failures.push(`${name}: ${JSON.stringify(detail)}`);
}

const TYPES = { json: "application/json", js: "text/javascript", css: "text/css", xml: "application/xml", html: "text/html" };
const message = (format, body, ...fields) => [`POST /x HTTP/1.1`, "Host: x", `Content-Type: ${TYPES[format] ?? format}`, ...fields, "", body].join("\r\n");
function send(text, change = prettifyToSend) {
	const { from, format } = messageBody(text);
	return text.slice(0, from) + change(text.slice(from), format);
}
/** Whether a pane offers Prettify for the text. */
function offered(text, body = messageBody(text), job = "prettifyToSend") {
	return Boolean(body.format) && wouldChange(job, text.slice(body.from), body.format);
}
const WORDS = ["a", "x  y", "z, w", "{b: 1}", "it is", "//c  d", "/* e */", "# f", "[1,  2]", "é  ü", "http://h/p?a=1&b=2", "</script>", "--b", "0"];

// A value as JSON, or as JavaScript takes it, with other quotes and comments.
function value(depth, loose) {
	const kind = random(depth > 3 ? 3 : 6);
	if (kind === 0) return pick(["1", "-2.50e+3", "9007199254740993", "true", "null", "0"]);
	if (kind <= 2) {
		const word = pick(WORDS);
		const quote = loose ? pick(['"', "'", "`"]) : '"';
		const escaped = random(4) ? "" : pick(["\\\\", `\\${quote}`, "\\n", "\\u0041"]);
		return `${quote}${word}${escaped}${quote}`;
	}
	const gap = () => space() + (loose === 2 && !random(6) ? pick(["/* a,  b */", "// it's,  c\n", "/* ' */"]) : "") + space();
	const items = some(4, () => `${gap()}${kind === 3 ? "" : `${loose ? pick(['"k"', "'k  1'", "k"]) : '"k"'}${gap()}:${gap()}`}${value(depth + 1, loose)}${gap()}`);
	return kind === 3 ? `[${items.join(",") || space()}]` : `{${items.join(",") || space()}}`;
}
const raw = (text, tokens = [], comments = []) => {
	for (const token of acorn.tokenizer(`(${text}\n)`, { ecmaVersion: "latest", onComment: (block, c) => comments.push([block, c.trimEnd()]) })) tokens.push(`${token.type.label} ${token.value?.pattern ?? token.value ?? ""}`);
	return JSON.stringify([tokens, comments]);
};
const parses = (text, parse) => {
	try {
		return JSON.stringify(parse(text));
	} catch {
		return null;
	}
};

const FRAGMENTS = {
	json: () => value(0, 0),
	js: () => pick(["var a=1;function f(){return a}", "if(a)b();else c()", "a={b:1,c:[2,3]};d(`x  y`)", "export default()=>{let q=/a  b/;return q}"]),
	css: () => pick(["a{color:red}b{top:0}", "@media print{a{b:c}}", "a{background:url(x  y)}"]),
	xml: () => pick(["<a><b>1</b><c/></a>", '<?xml version="1.0"?><r><i a="1  2"/><i/></r>']),
	html: () => pick(["<html><body><div><p>x</p></div></body></html>", "<div><p>a  b</p><pre> c </pre></div>"]),
};
const chunks = (body) => {
	const out = [];
	const eol = random(8) ? "\r\n" : "\n";
	for (let at = 0; at < body.length; ) {
		const n = 1 + random(body.length);
		const part = body.slice(at, at + n);
		at += n;
		const size = Buffer.byteLength(part).toString(16);
		out.push(`${pick(["", "", "0", "000"])}${random(2) ? size : size.toUpperCase()}${pick(["", "", ";a=b", ' ;q="v  w"', " "])}${eol}${part}${eol}`);
	}
	return `${out.join("")}0${pick(["", ";x"])}${eol}${pick(["", "", `X-Trailer:  1${eol}`])}${eol}`;
};
const mutate = (text) => {
	const at = random(text.length + 1);
	return pick([
		() => text.slice(0, at),
		() => text.slice(0, at) + pick(["'", '"', "`", "/", "//", "/*", "#", "\n", "\\", "{", "]", ",", ":", "  "]) + text.slice(at),
		() => text.slice(0, at) + text.slice(at + 1 + random(3)),
	])();
};
const solid = (text) => text.replace(/[\t-\r ]+/g, "");
const lenient = /"(?:[^"\\]|\\[^])*"?|[^"]/g;
/** The text's double-quoted strings, and what is outside them without whitespace. */
const outside = (text) => (text.match(lenient) ?? []).filter((t) => t[0] === '"' || /[^\t-\r ]/.test(t)).join("\u0000");

// Real text to mutate, for the formats whose readers are the suites' own.
const SOURCES = {
	js: String(await packageFile(JS_BUNDLES[0])),
	css: String(await packageFile(CSS_BUNDLES[0])),
	xml: xmlBody(20_000),
	html: htmlBody(20_000),
};
const PAGES = [...htmlInputs(fetchSuite(SUITES.html))].flat(2).filter((input) => typeof input === "string");
const READERS = {
	js: (a, b) => jsDifference(readJs(a, "script"), b, "script"),
	css: cssDifference,
	xml: (a, b) => xmlDifference(readXml(a), b),
	html: htmlDifference,
};

for (let round = 0; round < ROUNDS; round++) {
	for (const [format, source] of Object.entries(SOURCES)) {
		const from = random(source.length);
		const scripts = () => some(5, () => pick([FRAGMENTS.js, () => pick(["x\n++\ny", "return_/a  b/g", "`a  ${b+`c  d`}`", "a?.b??c", "for(;;)break", "let a=b\n(c)", "class A{b(){}static c=1}", "a=>{}", "label:{break label}"])])()).join(pick([";", "\n"]));
		let text = format === "js" && random(3) ? scripts() || "a" : format === "html" && random(2) ? pick(PAGES) : source.slice(random(3) ? from : 0).slice(0, 20 + random(400));
		for (let n = random(4); n >= 0; n--) text = mutate(text);
		let difference;
		const out = prettifyToSend(text, format);
		if (out === text) {
			count(`mutated ${format} left as it is`);
			continue;
		}
		try {
			difference = READERS[format](text, out);
		} catch {
			// Not a text this reader can read before the change.
			difference = undefined;
		}
		if (difference === undefined) count(`mutated ${format} its reader can't read`);
		else check(`mutated ${format}, by its reference reader`, !difference, [text, out, difference]);
	}
	// 1. Valid JSON reads the same, and compacts back to itself without its whitespace.
	const json = value(0, 0);
	for (const change of [prettifyToSend, compact]) {
		const out = change(json, "json");
		check("JSON, by JSON.parse", parses(json, JSON.parse) === parses(out, JSON.parse) && outside(json) === outside(out), [json, out]);
	}
	// 2. What JavaScript takes as an object: other quotes and comments.
	for (const loose of [1, 2]) {
		const text = value(0, loose);
		for (const change of [prettifyToSend, compact]) {
			const out = change(text, "json");
			if (out !== text) check(`other quotes${loose === 2 ? " and comments" : ""}, by acorn's tokens`, raw(text) === raw(out), [text, out]);
			else count("other quotes left as they are");
		}
	}
	// 3. Broken JSON: a double-quoted string never changes when it is changed at all.
	const broken = mutate(mutate(value(0, random(3))));
	for (const change of [prettifyToSend, compact]) {
		const out = change(broken, "json");
		if (out !== broken) check("broken JSON, by its strings", solid(out) === solid(broken) && (/['`]/.test(broken) || outside(out) === outside(broken)), [broken, out]);
		else count("broken JSON left as it is");
	}
	// 4. More than one value stays.
	const several = [...Array(2 + random(3))].map(() => JSON.stringify(parses(value(0, 0), JSON.parse) ?? 1)).map((v) => JSON.parse(v)).join(pick(["\n", "\r\n", " ", "\n\n"]));
	check("several JSON values stay", prettifyToSend(several, "json") === several && compact(several, "json") === several, several);

	for (const format of Object.keys(FRAGMENTS)) {
		const body = FRAGMENTS[format]();
		// 5. Chunked bodies stay, whole, cut short or with a wrong size.
		let coded = chunks(body);
		if (!random(3)) coded = coded.slice(0, 1 + coded.search(/[\r\n]/) + random(coded.length));
		if (!random(5)) coded = coded.replace(/^[\da-fA-F]+/, () => String(random(99)));
		const field = pick(["Transfer-Encoding: chunked", "transfer-encoding:chunked", "Transfer-Encoding: gzip, chunked", "Transfer-Encoding : chunked", "Transfer-Encoding:\tchunked"]);
		const chunked = message(format, coded, field);
		for (const change of [prettifyToSend, compact]) check("chunked stays", send(chunked, change) === chunked, chunked);
		check("chunked isn't offered, as a template too", !offered(chunked) && templateBody(chunked).format === null, chunked);
		// 6. The same body decoded is as it is without the field.
		const decoded = message(format, body, field);
		check("decoded is prettified", send(decoded).slice(decoded.indexOf("\r\n\r\n")) === send(message(format, body)).slice(message(format, body).indexOf("\r\n\r\n")), decoded);
		// 7. Framing and prefixes stay.
		const framed = pick([
			() => `--${pick(["b", "----WebKitFormBoundaryX1"])}\r\nContent-Disposition: form-data; name="a"\r\nContent-Type: ${TYPES[format]}\r\n\r\n${body}\r\n--b--\r\n`,
			() => `${body.length}${pick(["\n", "\r\n", " \n"])}${body}`,
			() => `${body}${pick(["", "\r\n", "\r\n\r\n"])}${pick(["GET", "POST"])} /admin?a=b HTTP/${pick(["1.1", "1.0", "2"])}\r\nHost:  a\r\n\r\n${pick(["", body])}`,
			() => `${format === "json" ? "" : `${pick([")]}'", ")]}',", "for(;;);", "while(1);", "{}&&"])}\n`}${body}${format === "json" ? "\nHTTP/1.1 200 OK\r\n\r\n" : ""}`,
			() => `0\r\n\r\n${body}`,
		])();
		const text = message(format, framed);
		check("framed stays", send(text) === text, text);
		check("framed isn't offered", !offered(text), text);
	}

	// 8. Templates: rendered with payloads that hold no quote or bracket, a JSON body reads the same.
	let n = 0;
	const template = value(0, 0).replace(/x {2}y|é {2}ü|null|(?<=")k(?=")/g, (was) => pick([was, `@@${was.replace(/"/g, "")}@@`, `@@p${n++}@@`]));
	const parts = templatePieces(template);
	// Marasi reads the escapes outside a marker.
	const read = (text) => text.replace(/\\([\\@])/g, "$1");
	const render = (text, payload) => {
		let at = 0;
		let out = "";
		for (const { from, to } of templatePieces(text)) {
			out += read(text.slice(at, from)) + payload;
			at = to;
		}
		return out + read(text.slice(at));
	};
	for (const change of [prettifyTemplate, compactTemplate]) {
		const out = change(template, "json");
		check("a template's markers stay", templatePieces(out).map((p) => out.slice(p.from, p.to)).join() === parts.map((p) => template.slice(p.from, p.to)).join(), [template, out]);
		for (const payload of ["7", "true", ""]) {
			const before = parses(render(template, payload), JSON.parse);
			if (before !== null) check("a rendered template, by JSON.parse", before === parses(render(out, payload), JSON.parse), [template, out, payload]);
		}
	}
}

for (const [name, n] of Object.entries(counts)) console.log(`${String(n).padStart(9)}  ${name}`);
console.log(`${failures.length} failures`);
for (const failure of failures.slice(0, 15)) console.log(failure.slice(0, 600));
process.exit(failures.length ? 1 : 0);
