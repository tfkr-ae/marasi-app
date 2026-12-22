// The benchmark's page. It mounts the Ledger drawer's response pane
// (DrawerEditorPane, so the drawer's editor with its real extensions) and
// times a pair's body going into it, raw and prettified, through the drawers'
// own `createShownText` (src/lib/prettify/shownText.js). It runs
// by itself, in any engine, and posts its samples to run.js.
//
//   ?rounds=5   how many times each case runs on this page
//   ?only=json  only the bodies whose id contains this
//   ?match=abc  mark this text in the pane, as a Ledger query's
//   ?regex=a.c  the same for a regular expression
import "../src/app.css";
import { tick } from "svelte";
import { get } from "svelte/store";
import { EditorView } from "@codemirror/view";
import { modeCurrent } from "@skeletonlabs/skeleton";
import DrawerEditorPane from "../src/lib/ledger/DrawerEditorPane.svelte";
import { marasiConfig } from "../src/stores.js";
import { prettify } from "../src/lib/prettify/client.js";
import { createShownText } from "../src/lib/prettify/shownText.js";
import { BODIES, generatedBody, httpResponse } from "./bodies.js";

const params = new URLSearchParams(location.search);
const ROUNDS = Number(params.get("rounds")) || 5;
const ONLY = params.get("only") ?? "";
const TERMS = [
	...(params.get("match") ? [{ text: params.get("match") }] : []),
	...(params.get("regex") ? [{ regex: params.get("regex"), flags: "i" }] : []),
];

// "auto" is the app's default and leaves these bodies uncoloured;
// "enabled" colours and folds them, as auto will a short raw body.
const MODES = ["auto", "enabled"];

const KINDS = ["raw", "prettified"];

// A run ends once nothing has held the thread this long, or for at most CAP.
const QUIET_MS = 700;
const CAP_MS = 8000;
// A gap this long counts as work, not as the heartbeat's own noise.
const BUSY_MS = 12;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The heartbeat: a message to itself, over and over. While anything holds the
// UI thread (script, layout, paint, garbage collection) no message arrives,
// so the longest gap is the longest freeze. Unlike the Long Tasks API it
// works the same in every engine.
const beat = { on: false, last: 0, gaps: [] };
const channel = new MessageChannel();
channel.port1.onmessage = () => {
	const now = performance.now();
	if (now - beat.last >= 2) beat.gaps.push([beat.last, now]);
	beat.last = now;
	if (beat.on) channel.port2.postMessage(0);
};
function startBeat() {
	beat.on = true;
	beat.gaps = [];
	beat.last = performance.now();
	channel.port2.postMessage(0);
}
async function settle() {
	const start = performance.now();
	for (;;) {
		await sleep(50);
		const busy = beat.gaps.findLast(([from, to]) => to - from >= BUSY_MS);
		const now = performance.now();
		if (now - Math.max(start, busy?.[1] ?? 0) >= QUIET_MS) return true;
		if (now - start >= CAP_MS) return false;
	}
}
const longest = (gaps) => gaps.reduce((max, [from, to]) => Math.max(max, to - from), 0);

// The first task after the next frame is drawn.
const painted = () =>
	new Promise((resolve) =>
		requestAnimationFrame(() => {
			const { port1, port2 } = new MessageChannel();
			port1.onmessage = () => resolve(performance.now());
			port2.postMessage(0);
		}),
	);

// The pane's text, and when the worker's answer came.
let answered = null;
const shownText = createShownText({
	prettify: async (...args) => {
		const text = await prettify(...args);
		answered = performance.now();
		return text;
	},
});
const target = document.getElementById("pane");
const pane = new DrawerEditorPane({
	target,
	props: {
		kind: "response",
		details: {},
		hasResponse: true,
		hasResponseBody: true,
		shown: get(shownText),
		wrap: true,
		syntaxMode: "auto",
		match: TERMS.length ? { terms: { response: TERMS }, lanes: { response: true } } : null,
	},
});
modeCurrent.set(true);

const editor = () => EditorView.findFromDOM(target);

let state;
let onReady = () => {};
shownText.subscribe((next) => {
	state = next;
	pane.$set({ shown: next });
	if (!next.pending) onReady();
});

// Selects a pair whose response is `raw`, and waits until its text is drawn.
let pairs = 0;
async function show(raw, { on }) {
	const start = performance.now();
	answered = null;
	const ready = new Promise((resolve) => (onReady = resolve));
	shownText.sync({ id: ++pairs, text: raw, on });
	await ready;
	await tick();
	const loaded = performance.now();
	const shown = await painted();
	return { roundTrip: answered && answered - start, load: loaded - (answered ?? start), shown };
}

async function run(body, mode, kind) {
	marasiConfig.set({ SyntaxMode: mode, WrapMode: "auto", VimEnabled: false });
	pane.$set({ syntaxMode: mode });
	await show(httpResponse("{}", body.contentType), { on: false });
	await sleep(250);

	startBeat();
	const start = performance.now();
	const { roundTrip, load, shown } = await show(body.raw, { on: kind === "prettified" });
	const settled = await settle();
	beat.on = false;

	// The editor normalizes line endings, so the head's CRs go.
	const { text } = state;
	const lines = text.split(/\r\n?|\n/);
	const doc = editor().state.doc;
	if (doc.lines !== lines.length || doc.line(1).text !== lines[0]) throw new Error(`${body.id}: the editor doesn't hold the text`);
	if (kind !== "raw" && lines.length < 100) throw new Error(`${body.id}: the text wasn't prettified`);
	const content = target.querySelector(".cm-content");
	if (!content.textContent.includes("HTTP/1.1 200 OK")) throw new Error(`${body.id}: the text isn't drawn`);

	const after = beat.gaps.filter(([from]) => from >= shown);
	return {
		body: body.id,
		mode,
		kind,
		roundTrip,
		load,
		showing: shown - start,
		freeze: longest(beat.gaps),
		freezeAfter: longest(after),
		// Where the freezes were, in ms from the selection: [from, length].
		freezes: beat.gaps.filter(([from, to]) => to - from >= BUSY_MS).map(([from, to]) => [Math.round(from - start), Math.round(to - from)]),
		settled,
		lines: lines.length,
		characters: text.length,
		wraps: content.classList.contains("cm-lineWrapping"),
		coloured: content.querySelectorAll(".cm-line span").length,
	};
}

async function main() {
	const bodies = [];
	for (const body of BODIES) {
		if (!body.id.includes(ONLY)) continue;
		const text = body.size ? generatedBody(body) : await (await fetch(`bodies/${body.file}`)).text();
		bodies.push({ ...body, raw: httpResponse(text, body.contentType) });
	}
	// The probe's own noise: the longest gap in a second with nothing to do.
	await sleep(500);
	startBeat();
	await sleep(1000);
	beat.on = false;
	const idle = longest(beat.gaps);

	const samples = [];
	for (let round = 0; round < ROUNDS; round++) {
		for (const body of bodies) {
			for (const mode of MODES) {
				for (const kind of KINDS) samples.push({ round, ...(await run(body, mode, kind)) });
			}
		}
	}
	return { userAgent: navigator.userAgent, idle, visibility: document.visibilityState, samples };
}

main()
	.then(
		(result) => result,
		(error) => ({ error: String(error?.stack ?? error) }),
	)
	.then((result) => fetch("result", { method: "POST", body: JSON.stringify(result) }));
