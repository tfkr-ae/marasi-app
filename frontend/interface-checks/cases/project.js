// The project's data through the SDK, against a real Marasi: the results are
// the Lua API's, method by method, and events reach only what listens.
import assert from "node:assert/strict";
import http from "node:http";
import { attachWebSocketEcho, captureGet, captureWebSocket } from "../wsStream.js";

const TITLE = "Compare";
const BYTES = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
const SPACES = ["documents", "settings", "traffic", "websocket", "streams", "logbook", "launchpad", "scope", "waypoints"];
// In Lua, not in the SDK: see the spec's "Left out". And the other way round.
const LUA_ONLY = ["launchpad.launch", "scope.add_rule", "scope.update_rule", "scope.remove_rule", "scope.matches"];
const SDK_ONLY = [
  "documents.on",
  "traffic.on",
  "traffic.highlight_labels",
  "websocket.on",
  "streams.on",
  "settings.get_all",
  "settings.on_change",
  "logbook.on",
  "launchpad.on",
];

const PERMISSIONS = ["traffic:read", "traffic:write", "logbook:read", "logbook:write", "launchpad:read", "launchpad:write", "scope:read", "waypoints:read", "waypoints:write"];
const FILES = {
  "manifest.json": JSON.stringify({
    id: "tfkr/interface-compare",
    name: TITLE,
    version: "1.0.0",
    permissions: PERMISSIONS,
    min_api_level: 1,
    settings: [
      { key: "word", label: "Word", type: "text", default: "none" },
      { key: "count", label: "Count", type: "number", default: 3 },
    ],
    clients: { "marasi-app": { ui: "assets/index.html", sdk: 1 } },
  }),
  // Calls any method of Lua's, its bytes as base64.
  "routes.lua": `
    local function readable(value)
      if type(value) ~= "table" then return value end
      local out = {}
      for key, item in pairs(value) do
        if (key == "raw" or key == "data" or key == "payload") and type(item) == "string" then
          out[key] = marasi.encoding.base64:encode(item)
        else
          out[key] = readable(item)
        end
      end
      return out
    end
    return { lua = { handler = function(input)
      local space = marasi[input.space](marasi)
      local first, second = space[input.method](space, table.unpack(input.args))
      return { first = readable(first), second = second }
    end } }`,
  "assets/index.html": `<!doctype html><title>${TITLE}</title><script>
    // What Lua can't hold: null, and which of [] and {} an empty table is.
    const plain = (value) => {
      if (value instanceof Uint8Array) return btoa(String.fromCharCode(...value));
      if (Array.isArray(value)) return value.length ? value.map(plain) : {};
      if (typeof value !== "object" || value === null) return value;
      return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, plain(item)]));
    };
    // The SDK's and Lua's answers to the same call.
    const both = async (space, method, ...args) => {
      const { first, second } = await marasi.call("lua", { space, method, args });
      const answer = await marasi[space][method](...args);
      return [plain(space === "scope" && method === "check" ? { first: answer[0], second: answer[1] } : answer), plain(space === "scope" && method === "check" ? { first, second } : first)];
    };
    window.heard = [];
  </script>`,
};

/** Sends one request through the proxy, with bytes both ways. */
function capture(t, origin, path) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: "127.0.0.1", port: t.proxyPort, method: "POST", path: `${origin}${path}`, headers: { Host: new URL(origin).host } }, (response) => response.resume().on("end", resolve));
    request.on("error", reject).end(BYTES);
  });
}

export default async function (t, report) {
  const { page } = t;
  const server = http.createServer((req, res) => {
    req.resume();
    if (req.url.startsWith("/sse")) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end("event: ping\ndata: hello stream\n\ndata: second event\n\n");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/octet-stream" }).end(BYTES);
  });
  attachWebSocketEcho(server, BYTES);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  try {
    await captureWebSocket(t.proxyPort, port, "/ws", "hello websocket");
    await captureGet(t.proxyPort, port, "/sse");
    await capture(t, origin, "/first?a=1");
    await capture(t, origin, "/second");
    await t.install(t.folder("compare", FILES), { word: "saved" });
    await t.click("[data-testid=interface-tile]", TITLE);
    await t.until("the interface", () => t.inside(TITLE, "marasi.ready().then(() => true)"));
    // An error there would otherwise read as "nothing".
    const inside = async (code) => {
      const answer = await t.inside(TITLE, `(async () => { ${code} })().then((value) => ({ value }), (err) => ({ error: err.code + ": " + err.message }))`);
      if (!answer || answer.error) throw new Error(answer?.error ?? "the interface didn't answer");
      return answer.value;
    };
    const same = async (space, method, ...args) => {
      const [sdk, lua] = await inside(`return both(${[space, method, ...args].map((a) => JSON.stringify(a)).join()})`);
      assert.deepEqual(sdk, lua, `${space}.${method}`);
      return sdk;
    };

    await report.check("the SDK has the Lua API's methods, with the same permissions", async () => {
      const sdk = await inside(`return ${JSON.stringify(SPACES)}.flatMap((space) => Object.keys(marasi[space]).map((name) => space + "." + name))`);
      const lua = [];
      for (const space of SPACES) lua.push(...[...(await t.marasi("rig", "api", space)).matchAll(/^([a-z]+):([a-z_]+)\(/gm)].map(([, of, name]) => `${of}.${name}`));
      assert.deepEqual(sdk.filter((name) => !SDK_ONLY.includes(name)).sort(), lua.filter((name) => !LUA_ONLY.includes(name)).sort());
    });

    const { items } = await inside("return marasi.traffic.list()");
    const [newest, oldest] = items.map(({ id }) => id);
    const ssePair = items.find((item) => item.streamed);
    assert.ok(ssePair, "expected a captured SSE streamed pair");
    const wsConn = await t.until("the closed WebSocket connection", async () => {
      const { items: conns } = await inside("return marasi.websocket.list()");
      const conn = conns[0];
      return conn && conn.state === "closed" && conn.message_count >= 2 ? conn : null;
    });
    const wsMsgs = await t.until("both WebSocket messages", async () => {
      const { items: msgs } = await inside(`return marasi.websocket.messages(${JSON.stringify(wsConn.id)})`);
      return msgs.length >= 2 ? msgs : null;
    });
    const wsMsgClient = wsMsgs.find((m) => m.direction === "client" && m.opcode === 1);
    const wsMsgServer = wsMsgs.find((m) => m.direction === "server" && m.is_binary);
    assert.ok(wsMsgClient && wsMsgServer, "expected both client and server WebSocket messages");
    const sseMsgs = await t.until("both SSE stream messages", async () => {
      const { items: msgs } = await inside(`return marasi.streams.messages(${JSON.stringify(ssePair.id)})`);
      return msgs.length >= 2 ? msgs : null;
    });
    // Everything there is to read, made with the SDK's own writes.
    const made = await inside(`
      const [newest, oldest] = ${JSON.stringify([newest, oldest])};
      const { traffic, logbook, launchpad, documents, waypoints } = marasi;
      await traffic.set_highlight(newest, 4);
      await traffic.set_note(newest, "a note");
      await traffic.set_metadata(newest, { nested: { list: [1, "two"] } });
      const testCase = await logbook.create_test_case({ title: "Case", description: "d", category: "c", tags: ["a", "b"], note: "n", requests: [newest] });
      const finding = await logbook.create_finding({ title: "Finding", severity: "high", writeup: "w", treatment_plan: "p", test_case_id: testCase.id, requests: [oldest] });
      const retest = await logbook.create_finding_retest(finding.id, { status: "vulnerable", note: "still reproduces", tested_at: "2026-12-29T10:00:00Z", requests: [oldest] });
      const artifact = await logbook.create_finding_artifact(finding.id, { filename: "f.bin", data: new Uint8Array([0, 255, 10, 13]) });
      await logbook.create_test_case_artifact(testCase.id, { filename: "t.txt", mime_type: "text/plain", data: "é" });
      const pad = await launchpad.create("Pad", "About it");
      await launchpad.link(pad.id, oldest);
      await launchpad.link(pad.id, newest);
      await launchpad.rename_entry(pad.id, newest, "Named");
      const doc = await documents.create("thing", { name: "Doc", body: { n: 1.5, deep: [true, { a: [] }] }, data_version: 2 });
      const bytes = Uint8Array.from({ length: 256 }, (_, i) => 255 - i);
      const file = await documents.create_attachment(doc.id, { filename: "all.bin", mime_type: "image/png", data: bytes });
      await waypoints.set_text("# compare\\n10.0.0.9 lab-box\\n127.0.0.1:8443 lab-box:8443\\nlab-box:8443 app.internal:443\\n10.0.0.5 app.internal api.internal\\n::1 ipv6.internal\\n");
      return { testCase, finding, retest, artifact, pad, doc, file };`);

    const reads = {
      "traffic.list": [[], [{ query: `path = "/second"`, limit: 1 }], [{ order_by: "path", limit: 1 }], [{ exclude: ["text/*"] }], [{ exclude: ["application/octet-stream"] }], [{ exclude_source: ["armory", "launchpad"] }]],
      "traffic.count": [[], [{ query: `path = "/second"` }], [{ after: oldest, as_of: newest }]],
      "traffic.get": [[newest], [oldest]],
      "traffic.get_metadata": [[newest]],
      "traffic.get_note": [[newest], [oldest]],
      "websocket.list": [[], [{ limit: 1 }]],
      "websocket.get": [[wsConn.id]],
      "websocket.get_by_request": [[wsConn.request_id]],
      "websocket.messages": [
        [wsConn.id],
        [wsConn.id, { direction: "client" }],
        [wsConn.id, { direction: "server" }],
        [wsConn.id, { query: 'direction = "client"', limit: 1 }],
        [wsConn.id, { q: "websocket", limit: 1 }],
        [wsConn.id, { payload_prefix: 4 }],
        [wsConn.id, { payload_prefix: 0 }],
      ],
      "websocket.message": [
        [wsConn.id, wsMsgClient.id],
        [wsConn.id, wsMsgServer.id],
      ],
      "streams.messages": [
        [ssePair.id],
        [ssePair.id, { direction: "response" }],
        [ssePair.id, { direction: "request" }],
        [ssePair.id, { query: 'payload:"hello"', limit: 1 }],
        [ssePair.id, { q: "second", limit: 1 }],
      ],
      "streams.message": [[ssePair.id, sseMsgs[0].id], [ssePair.id, sseMsgs[1].id]],
      "logbook.list_findings": [[]],
      "logbook.get_finding": [[made.finding.id]],
      "logbook.list_finding_retests": [[made.finding.id]],
      "logbook.get_finding_retest": [[made.finding.id, made.retest.id]],
      "logbook.list_test_cases": [[]],
      "logbook.get_test_case": [[made.testCase.id]],
      "logbook.get_artifact": [[made.artifact.id]],
      "launchpad.list": [[]],
      "launchpad.get": [[made.pad.id], [made.pad.id, { query: `path = "/second"` }]],
      "documents.list": [[], ["thing"], ["thing", { include_body: true, limit: 1 }], [{ kind: "none" }]],
      "documents.get": [[made.doc.id]],
      "documents.batch_get": [[[made.doc.id, made.finding.id]]],
      "documents.list_attachments": [[made.doc.id]],
      "documents.get_attachment": [[made.doc.id, made.file.id]],
      "settings.get": [["word"], ["count"]],
      "scope.rules": [[]],
      "scope.default_policy": [[]],
      "scope.enabled": [[]],
      "scope.check": [["example.com"], [`${origin}/first`]],
      "waypoints.list": [[]],
      "waypoints.text": [[]],
      "waypoints.resolve": [
        ["APP.INTERNAL:443"],
        ["app.internal:80"],
        ["app.internal"],
        ["api.internal:8080"],
        ["ipv6.internal"],
        ["ipv6.internal:443"],
        ["unmatched.internal:443"],
        ["https://app.internal"],
      ],
    };
    for (const [name, calls] of Object.entries(reads)) {
      await report.check(`${name} gives what Lua's gives`, async () => {
        for (const args of calls) await same(...name.split("."), ...args);
      });
    }
    await report.check("a page of traffic goes on where the last one ended", async () => {
      const page = await inside(`const first = await marasi.traffic.list({ limit: 1 }); return [first.items[0].id, (await marasi.traffic.list({ limit: 1, cursor: first.next_cursor, as_of: first.as_of })).items[0].id]`);
      assert.deepEqual(page, [newest, oldest]);
    });
    await report.check("websocket.messages and streams.messages cursor pagination matches Lua", async () => {
      const wsFirst = await same("websocket", "messages", wsConn.id, { limit: 1 });
      assert.ok(wsFirst.next_cursor);
      const wsSecond = await same("websocket", "messages", wsConn.id, { limit: 1, cursor: wsFirst.next_cursor });
      assert.notEqual(wsFirst.items[0].id, wsSecond.items[0].id);

      const stFirst = await same("streams", "messages", ssePair.id, { limit: 1 });
      assert.ok(stFirst.next_cursor);
      const stSecond = await same("streams", "messages", ssePair.id, { limit: 1, cursor: stFirst.next_cursor });
      assert.notEqual(stFirst.items[0].id, stSecond.items[0].id);
    });
    await report.check("the scope is the same with the switch off, and with rules", async () => {
      await t.marasi("scope", "exclude", "https://example.com");
      const [excluded] = Object.values(await same("scope", "check", "https://example.com/"));
      assert.equal(excluded, false);
      await same("scope", "rules");
      await t.marasi("scope", "disable");
      assert.deepEqual(await same("scope", "check", "https://example.com/"), { first: true });
      await t.marasi("scope", "enable");
    });

    await report.check("waypoints writes match Lua", async () => {
      const baseText = "# base\n10.0.0.5 app.internal api.internal\n";
      await same("waypoints", "set_text", baseText);
      const [addedSdk, addedLua] = await inside(`
        const lua = (await marasi.call("lua", { space: "waypoints", method: "add", args: ["added.internal", "10.0.0.21"] })).first;
        await marasi.waypoints.set_text(${JSON.stringify(baseText)});
        const sdk = await marasi.waypoints.add("added.internal", "10.0.0.21");
        return [plain(sdk), plain(lua)];
      `);
      assert.deepEqual(addedSdk, addedLua, "waypoints.add");
      await same("waypoints", "update", "api.internal", "10.0.0.22");
      const [removedSdk, removedLua] = await inside(`
        const before = await marasi.waypoints.text();
        const lua = (await marasi.call("lua", { space: "waypoints", method: "remove", args: ["added.internal"] })).first;
        await marasi.waypoints.set_text(before);
        const sdk = await marasi.waypoints.remove("added.internal");
        return [plain(sdk), plain(lua)];
      `);
      assert.deepEqual(removedSdk, removedLua, "waypoints.remove");
      const codes = await inside(`return Promise.all([
        marasi.waypoints.add("app.internal", "10.0.0.99").then(() => "ok", (err) => err.code),
        marasi.waypoints.update("missing.internal", "10.0.0.99").then(() => "ok", (err) => err.code),
        marasi.waypoints.remove("missing.internal").then(() => "ok", (err) => err.code),
        marasi.waypoints.set_text("a.internal b.internal\\nb.internal a.internal\\n").then(() => "ok", (err) => err.code),
      ])`);
      assert.deepEqual(codes, ["waypoint_already_exists", "not_found", "not_found", "invalid_waypoint_request"]);
      await same("waypoints", "set_text", "");
    });

    // A write answers what Lua reads of the same thing, but for its pairs and artifacts.
    await report.check("writes answer what Lua's answer", async () => {
      const updates = [
        ["documents", "update", made.doc.id, { body: { b: 1 }, name: "Again" }],
        ["documents", "rename", made.doc.id, "Renamed"],
        ["logbook", "update_finding", made.finding.id, { title: "New", test_case_id: "" }],
        ["logbook", "update_finding_retest", made.finding.id, made.retest.id, { status: "partial", note: "partially fixed" }],
        ["logbook", "update_test_case", made.testCase.id, { tags: [] }],
        ["launchpad", "update", made.pad.id, { name: "New" }],
        ["launchpad", "move_entries", made.pad.id, { request_ids: [newest], before_request_id: oldest }],
        ["traffic", "set_highlight", newest, 2],
        ["traffic", "set_note", newest, ""],
        ["traffic", "set_metadata", newest, { a: 1 }],
        ["launchpad", "rename_entry", made.pad.id, newest, ""],
      ];
      // The second of the two writes makes a Document's next revision.
      const later = ({ revision, updated_at, ...rest } = {}) => rest;
      for (const [space, method, ...args] of updates) {
        const [sdk, lua] = await inside(`return both(${JSON.stringify([space, method, ...args]).slice(1, -1)})`);
        assert.deepEqual(space === "documents" ? later(sdk) : (sdk ?? null), space === "documents" ? later(lua) : (lua ?? null), `${space}.${method}`);
      }
      const makes = [
        ["documents", "create", "thing", { name: "x", body: { a: 1 } }],
        ["logbook", "create_finding", { title: "x", severity: "Low" }],
        ["logbook", "create_finding_retest", made.finding.id, { status: "fixed", note: "verified", tested_at: "2026-12-30T10:00:00Z" }],
        ["logbook", "create_test_case", { title: "x" }],
        ["launchpad", "create", "x"],
      ];
      const fresh = ({ id, created_at, updated_at, ...rest }) => rest;
      for (const [space, method, ...args] of makes) {
        const [sdk, lua] = await inside(`return both(${JSON.stringify([space, method, ...args]).slice(1, -1)})`);
        assert.deepEqual(fresh(sdk), fresh(lua), `${space}.${method}`);
        assert.deepEqual(Object.keys(sdk), Object.keys(lua));
      }
      for (const [method, parent] of [["create_finding_artifact", made.finding.id], ["create_test_case_artifact", made.testCase.id]]) {
        const [sdk, lua] = await inside(`return both("logbook", ${JSON.stringify(method)}, ${JSON.stringify(parent)}, { filename: "cmp.txt", mime_type: "text/plain", data: "hi" })`);
        assert.deepEqual(fresh(sdk), fresh(lua), `logbook.${method}`);
        assert.deepEqual(Object.keys(sdk), Object.keys(lua));
        await inside(`await marasi.logbook.delete_artifact(${JSON.stringify(sdk.id)}); await marasi.call("lua", { space: "logbook", method: "delete_artifact", args: [${JSON.stringify(lua.id)}] });`);
      }
    });
    await report.check("links, unlinks and deletes show in Lua too", async () => {
      const left = await inside(`
        const { logbook, launchpad, documents } = marasi;
        const [f, r, c, p, d] = ${JSON.stringify([made.finding.id, made.retest.id, made.testCase.id, made.pad.id, made.doc.id])};
        await logbook.link_finding(f, "${newest}");
        await logbook.link_finding_retest(f, r, "${newest}");
        await logbook.link_test_case(c, "${oldest}");
        await logbook.unlink_finding(f, "${oldest}");
        await logbook.unlink_finding_retest(f, r, "${oldest}");
        await logbook.unlink_test_case(c, "${newest}");
        await launchpad.unlink(p, "${newest}");
        await logbook.delete_artifact("${made.artifact.id}");
        const lua = async (space, method, ...args) => (await marasi.call("lua", { space, method, args })).first;
        const finding = await lua("logbook", "get_finding", f);
        const retest = await lua("logbook", "get_finding_retest", f, r);
        const counts = [finding.items, finding.artifacts, retest.items, (await lua("logbook", "get_test_case", c)).items, (await lua("launchpad", "get", p)).items].map((l) => l.length);
        const deleted = await documents.delete_attachment(d, "${made.file.id}");
        await documents.delete(d);
        await logbook.delete_finding_retest(f, r);
        const retestGone = await logbook.get_finding_retest(f, r).then(() => "there", (err) => err.code);
        await logbook.delete_finding(f);
        await logbook.delete_test_case(c);
        await launchpad.delete(p);
        const gone = await Promise.all([documents.get(d), logbook.get_finding(f), logbook.get_test_case(c), launchpad.get(p)].map((read) => read.then(() => "there", (err) => err.code)));
        return { counts, deleted, retestGone, gone };`);
      assert.deepEqual(left, { counts: [1, 0, 1, 1, 1], deleted: { id: made.file.id, document_id: made.doc.id }, retestGone: "not_found", gone: Array(4).fill("not_found") });
    });
    await report.check("bytes survive a round trip", async () => {
      const [same256, raws, wsBin] = await inside(`
        const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
        const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
        const doc = await marasi.documents.create("bytes", { name: "b", body: 1 });
        const { id } = await marasi.documents.create_attachment(doc.id, { filename: "b", data: bytes });
        const finding = await marasi.logbook.create_finding({ title: "b" });
        const artifact = await marasi.logbook.create_finding_artifact(finding.id, { filename: "b", data: bytes });
        const pair = await marasi.traffic.get("${newest}");
        const wsMsg = await marasi.websocket.message(${JSON.stringify(wsConn.id)}, ${JSON.stringify(wsMsgServer.id)});
        return [
          [(await marasi.documents.get_attachment(doc.id, id)).data, (await marasi.logbook.get_artifact(artifact.id)).data].map((data) => equal(data, bytes)),
          [pair.request.raw, pair.response.raw].map((raw) => equal(raw.slice(-256), bytes)),
          wsMsg.payload instanceof Uint8Array && equal(wsMsg.payload, bytes),
        ];`);
      assert.deepEqual([same256, raws, wsBin], [[true, true], [true, true], true]);
    });
    await report.check("a pair that isn't there is refused by every method that names one", async () => {
      const none = "01980000-0000-7000-8000-000000000001";
      const codes = await inside(`return Promise.all([
        ...[["get"], ["get_metadata"], ["get_note"], ["set_highlight", 1], ["set_metadata", {}], ["set_note", "x"], ["set_note", null]].map(([name, value]) => marasi.traffic[name]("${none}", value)),
        marasi.websocket.get("${none}"),
        marasi.websocket.get_by_request("${none}"),
        marasi.websocket.messages("${none}"),
        marasi.websocket.message("${wsConn.id}", "${none}"),
        marasi.streams.messages("${none}"),
        marasi.streams.message("${ssePair.id}", "${none}"),
      ].map((p) => p.then(() => "ok", (err) => err.code)))`);
      assert.deepEqual(codes, Array(13).fill("not_found"));
    });

    await report.check("only the events it listens to reach it", async () => {
      await inside(`
        marasi.traffic.on("response", ({ id, status_code }) => heard.push(["response", status_code]));
        marasi.websocket.on("opened", ({ state }) => heard.push(["ws.opened", state]));
        marasi.websocket.on("message", ({ direction, payload }) => heard.push(["ws.message", direction, payload instanceof Uint8Array]));
        marasi.websocket.on("closed", ({ state, close_code }) => heard.push(["ws.closed", state, close_code]));
        marasi.streams.on("message", ({ framing, payload, payload_truncated }) => heard.push(["streams.message", framing, payload instanceof Uint8Array, payload_truncated]));
        marasi.documents.on("created", ({ name }) => heard.push(["created", name]));
        marasi.logbook.on("finding.created", ({ title }) => heard.push(["finding.created", title]));
        marasi.launchpad.on("created", ({ name }) => heard.push(["launchpad.created", name]));
        marasi.on_resync(() => heard.push(["resync"]));
        await marasi.log("listening");`);
      await capture(t, origin, "/third");
      await captureWebSocket(t.proxyPort, port, "/ws-live", "live ws");
      await captureGet(t.proxyPort, port, "/sse-live");
      await inside(`
        await marasi.documents.create("thing", { name: "heard", body: 1 });
        const f = await marasi.logbook.create_finding({ title: "Heard finding" });
        await marasi.logbook.delete_finding(f.id);
        const p = await marasi.launchpad.create("Heard pad");
        await marasi.launchpad.delete(p.id);
      `);
      await t.until("all expected live events", async () => {
        const events = await inside("return heard");
        return (
          events.some((e) => e[0] === "created") &&
          events.some((e) => e[0] === "finding.created") &&
          events.some((e) => e[0] === "launchpad.created") &&
          events.some((e) => e[0] === "response" && e[1] === 200) &&
          events.some((e) => e[0] === "ws.opened") &&
          events.some((e) => e[0] === "ws.message" && e[1] === "client" && e[2] === true) &&
          events.some((e) => e[0] === "ws.message" && e[1] === "server" && e[2] === true) &&
          events.some((e) => e[0] === "ws.closed" && e[1] === "closed") &&
          events.some((e) => e[0] === "streams.message" && e[1] === "sse" && e[2] === true && e[3] === false)
        );
      });
    });
    await report.check("marasi.info, traffic.highlight_labels, settings.get_all and settings.on_change work live", async () => {
      const info = await inside("return { ...marasi.info }");
      assert.equal(info.package_id, "tfkr/interface-compare");
      assert.equal(info.rig_version, "1.0.0");
      assert.equal(info.api_level, 1);
      assert.equal(info.development, false);
      assert.equal(info.project_name, "scratchpad");
      assert.ok(info.rig_id);

      assert.deepEqual(await inside("return marasi.settings.get_all()"), { word: "saved", count: 3 });

      const labels = await inside("return marasi.traffic.highlight_labels()");
      assert.equal(Object.keys(labels).length, 8);
      assert.equal(labels[1], "Red");
      const { url, password } = JSON.parse(await t.marasi("service", "control", "pair", "--json"));
      const setRes = await fetch(`${url}/client-settings/marasi-app/ledger.highlight.3`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${password}`, "Content-Type": "application/json" },
        body: JSON.stringify({ value: "IDOR" }),
      });
      assert.equal(setRes.status, 200);
      await t.until("updated highlight label", async () => (await inside("return marasi.traffic.highlight_labels()"))[3] === "IDOR");

      await inside(`
        window.settingsUpdates = [];
        marasi.settings.on_change((next) => window.settingsUpdates.push(next));
        await marasi.log("listening-settings");
      `);
      await t.click(".nav-rail a", "Rigging");
      await page.waitFor(`location.pathname.startsWith("/extensions")`);
      await t.click("[data-testid=extensions-page] [role=option]", TITLE);
      const wordInput = `document.querySelector('[data-testid=extensions-page] input[type=text]')`;
      await page.waitFor(`Boolean(${wordInput})`);
      await page.evaluate(`(() => {
        const el = ${wordInput};
        el.value = "live-updated";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      await t.until("settings.on_change fired", async () => (await inside("return window.settingsUpdates.at(-1)?.word")) === "live-updated");
      await t.click("[data-testid=interface-tile]", TITLE);
      await t.until("back on compare", () => page.evaluate(`location.pathname.startsWith("/extension/")`));
    });
    await report.check("on_resync runs after events were missed, and not before", async () => {
      assert.equal(await inside("return heard.some(([name]) => name === 'resync')"), false);
      const before = (await inside("return marasi.traffic.count()")).count;
      await inside("marasi.on_resync(async () => heard.push(['read again', (await marasi.traffic.count()).count]))");
      // The same address again, once something happened without it. The app
      // turns it back on by itself too, and may be first.
      const { url, password } = JSON.parse(await t.marasi("service", "control", "pair", "--json"));
      const { hostname, port } = new URL(url);
      await t.marasi("service", "control", "stop");
      await capture(t, origin, "/while-away");
      await t.marasi("service", "control", "start", "--address", hostname, "--port", port, "--password", password).catch(() => {});
      const read = await t.until("the resync", async () => (await inside("return heard.filter(([name]) => name === 'read again').map(([, count]) => count)"))[0]);
      assert.equal(read, before + 1);
    });

    await report.check("the example uses every method", async () => {
      await t.install(t.folder("example"));
      await t.click("[data-testid=interface-tile]", "Example");
      await t.until("the example", () => t.inside("Interface Example", "marasi.ready().then(() => true)"));
      await t.inside("Interface Example", `document.querySelector("#project [data-do=try]").click()`);
      const said = await t.until("its answer", () => t.inside("Interface Example", `document.querySelector("#project [role=status]").textContent`));
      assert.match(said, /^Every method answered/);
      const [used, all] = await t.inside("Interface Example", `[[...document.querySelectorAll("#project li")].map((e) => e.textContent), ${JSON.stringify(SPACES)}.flatMap((space) => Object.keys(marasi[space]).filter((name) => name !== "on" && name !== "on_change").map((name) => space + "." + name))]`);
      assert.deepEqual([...new Set(used)].sort(), all.sort());
      assert.equal(await page.evaluate(`Boolean(document.querySelector("[data-testid=interface-stopped]"))`), false);
    });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
