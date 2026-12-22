// Runs the Prettify benchmark (scripts/bench-prettify.sh) in headless Chrome
// and, on macOS, in WKWebView, and writes the figures to results/.
//
//   node frontend/prettify-bench/run.js [--pages 3] [--rounds 5] [--only json] [--engine chrome|webview] [--match text] [--regex source] [--limits 5] [--throttle 4] [--dry]
//
// Each engine opens the page `pages` times, so the first use of a cold page
// and worker is in the figures too. --dry prints without writing results/.
// --match and --regex time the pane with a Ledger query's marks, always dry.
// --limits 5 is for CI (prettify.yml): dry too, it fails when a median is over
// that many times its target. --throttle slows Chrome's page as a slow machine would.
// Each engine's figures are written once it is done, and an engine that isn't
// run keeps the ones it has.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { launchChrome } from "../tool-checks/chrome.js";
import { packageFile } from "../prettify-checks/suites.js";
import { PACKAGES } from "./bodies.js";
import { judge, loosened, misses, summarize } from "./report.js";
import { markdown } from "./markdown.js";

const { values: options } = parseArgs({
	options: {
		pages: { type: "string", default: "3" },
		rounds: { type: "string", default: "5" },
		only: { type: "string", default: "" },
		engine: { type: "string" },
		match: { type: "string", default: "" },
		regex: { type: "string", default: "" },
		limits: { type: "string" },
		throttle: { type: "string", default: "1" },
		dry: { type: "boolean", default: false },
	},
});

if (options.match || options.regex || options.limits || options.throttle !== "1") options.dry = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const work = path.join(here, "..", ".prettify-bench");
const pageDir = path.join(work, "page");
const bodiesDir = path.join(work, "bodies");
const PAGE_TIMEOUT_MS = 30 * 60_000;
// How often a page whose window was covered is opened again, and how long after.
const COVERED_TRIES = 20;
const COVERED_WAIT_MS = 30_000;

async function fetchBodies() {
	fs.mkdirSync(bodiesDir, { recursive: true });
	for (const [id, pin] of Object.entries(PACKAGES)) fs.writeFileSync(path.join(bodiesDir, `${id}.${pin.format}`), await packageFile(pin, bodiesDir));
}

let onResult = () => {};
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css" };
const server = http.createServer(async (req, res) => {
	const { pathname } = new URL(req.url, "http://localhost");
	if (req.method === "POST" && pathname === "/result") {
		const chunks = [];
		for await (const chunk of req) chunks.push(chunk);
		res.writeHead(204).end();
		return onResult(JSON.parse(Buffer.concat(chunks)));
	}
	const root = pathname.startsWith("/bodies/") ? work : pageDir;
	const file = path.join(root, pathname === "/" ? "index.html" : pathname);
	if (!file.startsWith(root) || !fs.existsSync(file)) return res.writeHead(404).end();
	res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
	fs.createReadStream(file).pipe(res);
});

/** Opens the page with `open(url, fail)`, which resolves to a close function, and waits for its result. */
async function visit(open, url) {
	let timer;
	let fail;
	const result = new Promise((resolve, reject) => {
		fail = reject;
		onResult = resolve;
		timer = setTimeout(() => reject(new Error("the page sent no result")), PAGE_TIMEOUT_MS);
	});
	const close = await open(url, fail);
	try {
		const value = await result;
		if (value.error) throw new Error(value.error);
		return value;
	} finally {
		clearTimeout(timer);
		await close();
	}
}

/** `visit`, again from the start while the window gets covered: none of a covered page's samples count. */
async function visitUncovered(open, url) {
	for (let tries = 1; ; tries++) {
		try {
			return await visit(open, url);
		} catch (error) {
			if (!error.covered || tries >= COVERED_TRIES) throw error;
			console.log("  the window was covered: opening the page again");
			await new Promise((resolve) => setTimeout(resolve, COVERED_WAIT_MS));
		}
	}
}

const ENGINES = {
	chrome: {
		label: "Chrome (headless)",
		async open(url) {
			const chrome = await launchChrome({ width: 800, height: 600, cpuThrottle: Number(options.throttle), cores: 0 });
			await chrome.page.goto(url);
			return () => chrome.close();
		},
	},
	webview: {
		label: "macOS webview (WKWebView)",
		skip: process.platform === "darwin" ? null : "not macOS",
		async open(url, fail) {
			const binary = path.join(work, "webview");
			execFileSync("swiftc", ["-O", path.join(here, "webview.swift"), "-o", binary], { stdio: "inherit" });
			const child = spawn(binary, [url], { stdio: "inherit" });
			child.on("exit", (code) => {
				if (code === 3) fail(Object.assign(new Error("the webview's window was covered, so its figures would be a background app's; run it again"), { covered: true }));
				else if (code) fail(new Error(`the webview exited with ${code}`));
			});
			return () => child.kill();
		},
	},
};

await fetchBodies();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/?rounds=${options.rounds}&only=${options.only}&match=${encodeURIComponent(options.match)}&regex=${encodeURIComponent(options.regex)}`;

const results = path.join(here, "results");
const resultsJson = path.join(results, "results.json");
const machine = `${os.cpus()[0].model}, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.type()} ${os.release()}`;
const report = { machine, engines: {} };
if (!options.dry && fs.existsSync(resultsJson)) {
	const recorded = JSON.parse(fs.readFileSync(resultsJson, "utf8"));
	// Another machine's figures don't belong beside this one's.
	if (recorded.machine === machine) {
		for (const [name, engine] of Object.entries(recorded.engines)) {
			report.engines[name] = { ...engine, date: engine.date ?? recorded.date, samples: engine.samples.map((sample) => JSON.parse(sample)) };
		}
	}
}

function write() {
	fs.mkdirSync(results, { recursive: true });
	fs.writeFileSync(path.join(results, "results.md"), markdown(report));
	// One sample a line, so a new run's diff can be read.
	const json = JSON.stringify(report, (key, value) => (key === "samples" ? value.map((s) => JSON.stringify(s)) : typeof value === "number" ? Math.round(value * 10) / 10 : value), "\t");
	fs.writeFileSync(resultsJson, `${json}\n`);
}

try {
	for (const [name, engine] of Object.entries(ENGINES)) {
		if (options.engine && options.engine !== name) continue;
		if (engine.skip) {
			console.log(`${engine.label}: not measured (${engine.skip})`);
			continue;
		}
		const pages = [];
		for (let i = 0; i < Number(options.pages); i++) {
			console.log(`${engine.label}: page ${i + 1} of ${options.pages}`);
			pages.push(await visitUncovered(engine.open, url));
		}
		const samples = pages.flatMap((page, index) => page.samples.map((sample) => ({ page: index, ...sample })));
		const rows = summarize(samples);
		report.engines[name] = {
			label: engine.label,
			date: new Date().toISOString().slice(0, 10),
			userAgent: pages[0].userAgent,
			idle: Math.max(...pages.map((page) => page.idle)),
			rows,
			verdicts: judge(rows),
			samples,
		};
		if (!options.dry) write();
	}
} finally {
	server.close();
	server.closeAllConnections();
}

console.log(`\n${markdown(report)}`);

if (options.limits) {
	const limits = loosened(Number(options.limits));
	const missed = Object.values(report.engines).flatMap(({ rows }) => misses(judge(rows, limits)));
	console.log(missed.length ? `Over ${options.limits} times the target:\n  ${missed.join("\n  ")}` : `Every median is within ${options.limits} times its target.`);
	process.exitCode = missed.length ? 1 : 0;
}
