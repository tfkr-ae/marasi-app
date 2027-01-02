// The type definitions (sdk/marasi.d.ts) against a real Marasi: what every
// method and event gives has the fields its type says, all of them and no
// more, and the options are the Lua API's.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { attachWebSocketEcho, captureGet, captureWebSocket } from "../wsStream.js";

const TITLE = "Types";
const TYPES = fileURLToPath(new URL("../../src/lib/extensions/interface/sdk/marasi.d.ts", import.meta.url));
const TSC = fileURLToPath(new URL("../../node_modules/typescript/bin/tsc", import.meta.url));
const EVENTS = {
  traffic: ["request", "response", "changed", "metadata.updated", "note.updated", "note.deleted"],
  websocket: ["opened", "message", "closed"],
  streams: ["message"],
  documents: ["created", "updated", "deleted", "attachment.created", "attachment.deleted"],
  logbook: [
    "finding.created",
    "finding.updated",
    "finding.deleted",
    "finding.linked",
    "finding.unlinked",
    "finding.retest.created",
    "finding.retest.updated",
    "finding.retest.deleted",
    "finding.retest.linked",
    "finding.retest.unlinked",
    "test_case.created",
    "test_case.updated",
    "test_case.deleted",
    "test_case.linked",
    "test_case.unlinked",
    "artifact.created",
    "artifact.deleted",
  ],
  launchpad: ["created", "updated", "deleted", "linked", "unlinked", "entry_renamed", "entries_moved"],
};
const EVENT_TYPES = {
  traffic: "TrafficEvents",
  websocket: "WebSocketEvents",
  streams: "StreamEvents",
  documents: "DocumentEvents",
  logbook: "LogbookEvents",
  launchpad: "LaunchpadEvents",
};
const SPACES = ["settings", "documents", "traffic", "websocket", "streams", "logbook", "launchpad", "scope", "waypoints"];

/** Notes each answer, and each event, before the example's part gets it. */
const RECORDER = `
  window.answers = [];
  window.events = [];
  const real = window.marasi;
  const noting = (space) => new Proxy({}, { get: (_, name) => name === "on" || name === "on_change" ? real[space][name] : async (...args) => {
    const value = await real[space][name](...args);
    answers.push([space, name, value]);
    return value;
  } });
  window.marasi = { ...real, ${SPACES.map((space) => `${space}: noting("${space}")`).join(", ")} };
  for (const [space, names] of Object.entries(${JSON.stringify(EVENTS)})) for (const name of names) real[space].on(name, (value) => events.push([space, name, value]));`;

// Bytes don't come through as JSON, so they are marked.
const plain = (what) => `JSON.stringify(${what}, (key, value) => value instanceof Uint8Array ? "bytes!" : value)`;
const asCode = (value) => JSON.stringify(value).replaceAll('"bytes!"', "new Uint8Array()");

export default async function (t, report) {
  const server = http.createServer((req, res) => {
    if (req.url === "/sse") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end("data: hello stream\n\n");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain" }).end("hello");
  });
  attachWebSocketEcho(server, Buffer.from("server bytes"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const capture = () => captureGet(t.proxyPort, port, "/");
  try {
    const example = t.folder("example");
    const manifest = JSON.parse(fs.readFileSync(path.join(example, "manifest.json"), "utf8"));
    const part = fs.readFileSync(new URL("../extensions/example/web/parts/project.html", import.meta.url), "utf8");
    await t.marasi("scope", "exclude", "https://example.com");
    await t.install(t.folder("types", { "manifest.json": JSON.stringify({ ...manifest, id: "tfkr/interface-types", name: TITLE }), "assets/web/index.html": `<!doctype html><title>${TITLE}</title><script>${RECORDER}</script>${part}` }));
    await t.click("[data-testid=interface-tile]", manifest.clients["marasi-app"].rail.label);
    await t.until("the interface", () => t.inside(TITLE, "marasi.ready().then(() => true)"));
    await captureWebSocket(t.proxyPort, port, "/ws", "hello ws");
    await captureGet(t.proxyPort, port, "/sse");
    await capture();
    await t.until("all captured traffic, websocket and stream events", () =>
      t.inside(
        TITLE,
        `events.some(([s, n]) => s === "traffic" && n === "response") && events.some(([s, n]) => s === "websocket" && n === "closed") && events.some(([s, n]) => s === "websocket" && n === "message") && events.some(([s, n]) => s === "streams" && n === "message")`,
      ),
    );
    await t.inside(TITLE, `document.querySelector("#project [data-do=try]").click()`);
    const said = await t.until("its answer", () => t.inside(TITLE, `document.querySelector("#project [role=status]").textContent`));
    assert.match(said, /^Every method answered/);
    // The one event the example's part doesn't cause.
    await t.inside(TITLE, `marasi.traffic.list().then(({ items }) => marasi.traffic.set_note(items[0].id, null))`);
    const missing = `${JSON.stringify(Object.entries(EVENTS).flatMap(([space, names]) => names.map((name) => [space, name])))}.filter(([space, name]) => !events.some((e) => e[0] === space && e[1] === name)).join(" ")`;
    await t.until("every event", async () => (await t.inside(TITLE, missing)) === "");

    const [answers, events, theme, info] = JSON.parse(await t.inside(TITLE, plain("[answers, events, marasi.ui.theme, { ...marasi.info }]")));
    /** What the compiler says of `lines` over the types, "" for nothing. */
    const compile = (name, lines) => {
      const folder = t.folder(name, { "answers.ts": lines.join("\n"), "marasi.d.ts": fs.readFileSync(TYPES, "utf8") });
      return new Promise((resolve) => execFile(process.execPath, [TSC, "--noEmit", "--strict", "--target", "es2022", "answers.ts", "marasi.d.ts"], { cwd: folder }, (err, stdout, stderr) => resolve(err ? stdout + stderr || err.message : "")));
    };
    const lines = [
      // One with nothing to say answers null.
      "type Answer<Method extends (...args: any) => any> = [Awaited<ReturnType<Method>>] extends [void] ? null : Awaited<ReturnType<Method>>;",
      ...answers.map(([space, name, value], i) => `const a${i}: Answer<Marasi.SDK["${space}"]["${name}"]> = ${asCode(value)};`),
      ...events.map(([space, name, value], i) => `const e${i}: Marasi.${EVENT_TYPES[space]}["${name}"] = ${asCode(value)};`),
      `const theme: Marasi.Theme = ${asCode(theme)};`,
      `const info: Marasi.RigInfo = ${asCode(info)};`,
    ];
    await report.check("every answer and event has its type's fields, and no other", async () => {
      assert.ok(answers.length > 40, `${answers.length} answers`);
      assert.equal(await compile("typed", lines), "");
    });
    await report.check("a field more or less would be noticed", async () => {
      const at = answers.findIndex(([, name]) => name === "list_findings");
      const [finding] = answers[at][2];
      const { title, ...less } = finding;
      const said = await compile("mistyped", [`const more: Marasi.Finding[] = ${asCode([{ ...finding, extra: 1 }])};`, `const less: Marasi.Finding[] = ${asCode([less])};`]);
      assert.match(said, /answers\.ts\(1.*extra.* does not exist/);
      assert.match(said, /answers\.ts\(2.*'title' is missing/);
    });

    await report.check("the options are the Lua API's, the needed ones too", async () => {
      const source = ts.createSourceFile("marasi.d.ts", fs.readFileSync(TYPES, "utf8"), ts.ScriptTarget.Latest, true);
      const types = new Map();
      source.forEachChild(function visit(node) {
        if (ts.isInterfaceDeclaration(node)) types.set(node.name.text, node);
        else ts.forEachChild(node, visit);
      });
      const fieldsOf = (name) => {
        const node = types.get(name);
        const parents = (node.heritageClauses ?? []).flatMap((clause) => clause.types.map((type) => type.expression.getText()));
        return new Map([...parents.flatMap((parent) => [...fieldsOf(parent)]), ...node.members.map((member) => [member.name.text, member.questionToken ? "?" : ""])]);
      };
      let compared = 0;
      for (const space of SPACES) {
        const [, type] = [...types].find(([name]) => name.toLowerCase() === space);
        const lua = new Map([...(await t.marasi("rig", "api", space)).matchAll(/^[a-z]+:([a-z_]+)\(.*?\{([^}]*)\}/gm)].map(([, method, fields]) => [method, fields.split(", ").map((field) => field.split(":")[0]).sort()]));
        for (const method of type.members.filter(ts.isMethodSignature)) {
          const wanted = lua.get(method.name.text);
          if (!wanted) continue;
          const options = method.parameters.map((parameter) => /\w+(?:Options|Fields)\b/.exec(parameter.type.getText())?.[0]).find(Boolean);
          assert.ok(options, `${space}.${method.name.text}`);
          // `q` is only another name for `query` when Lua doesn't list it explicitly.
          const has = [...fieldsOf(options)].filter(([name]) => name !== "q" || wanted.includes("q?")).map(([name, optional]) => name + optional);
          assert.deepEqual(has.sort(), wanted, `${space}.${method.name.text}`);
          compared++;
        }
      }
      assert.ok(compared >= 12, `${compared} methods`);
    });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
