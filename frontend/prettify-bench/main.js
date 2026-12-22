// The benchmark's page. It mounts the Ledger drawer's response pane
// (DrawerEditorPane, so the drawer's editor with its real extensions) and
// times a pair's body going into it, raw and prettified in a worker. It runs
// by itself, in any engine, and posts its samples to run.js.
//
//   ?rounds=5   how many times each case runs on this page
//   ?only=json  only the bodies whose id contains this
import "../src/app.css";
import { tick } from "svelte";
import { EditorView } from "@codemirror/view";
import { modeCurrent } from "@skeletonlabs/skeleton";
import DrawerEditorPane from "../src/lib/ledger/DrawerEditorPane.svelte";
import { marasiConfig } from "../src/stores.js";
import { textInSlices } from "../src/lib/editorText.js";
import { createPrettifier, prettify } from "../src/lib/prettify/client.js";
import { BODIES, httpResponse, jsonBody } from "./bodies.js";
import { addStandIn, standsIn } from "./standIn.js";

const params = new URLSearchParams(location.search);
const ROUNDS = Number(params.get("rounds")) || 5;
const ONLY = params.get("only") ?? "";

// "auto" is the app's default and leaves these bodies uncoloured;
// "enabled" colours and folds them, as auto will a short raw body.
const MODES = ["auto", "enabled"];

// "raw" and "prettified" give the editor a string, as the drawer does today;
// "sliced" is prettified too, but its document is built in slices first
// (src/lib/editorText.js).
const KINDS = ["raw", "prettified", "sliced"];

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

const target = document.getElementById("pane");
const pane = new DrawerEditorPane({
	target,
	props: {
		kind: "response",
		details: {},
		hasResponse: true,
		hasResponseBody: true,
		bodies: { request: "", response: "" },
		wrap: true,
		syntaxMode: "auto",
	},
});
modeCurrent.set(true);

// The app's own client and worker, except for a format the app can't
// prettify yet.
const standIn = createPrettifier(() => new Worker(new URL("./standIn.worker.js", import.meta.url), { type: "module" }));
const prettifiers = Object.fromEntries(BODIES.map(({ format }) => [format, standsIn(format) ? standIn : prettify]));
addStandIn();

const editor = () => EditorView.findFromDOM(target);

// Puts `text` in the pane and waits until it is drawn.
async function show(text, { sliced = false } = {}) {
	const start = performance.now();
	const response = sliced ? await textInSlices(text) : text;
	pane.$set({ bodies: { request: "", response } });
	await tick();
	const loaded = performance.now();
	const shown = await painted();
	return { load: loaded - start, shown };
}

async function run(body, mode, kind) {
	marasiConfig.set({ SyntaxMode: mode, WrapMode: "auto", VimEnabled: false });
	pane.$set({ syntaxMode: mode });
	await show(httpResponse("{}", body.contentType));
	await sleep(250);

	startBeat();
	const start = performance.now();
	let text = body.raw;
	let roundTrip = null;
	if (kind !== "raw") {
		text = await prettifiers[body.format](body.raw);
		roundTrip = performance.now() - start;
	}
	const { load, shown } = await show(text, { sliced: kind === "sliced" });
	const settled = await settle();
	beat.on = false;

	// The editor normalizes line endings, so the head's CRs go.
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
		const text = body.size ? jsonBody(body.size) : await (await fetch(`bodies/${body.file}`)).text();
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
