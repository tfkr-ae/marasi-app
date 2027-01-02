// The project's data through the SDK (parts/traffic.js, logbook.js,
// launchpad.js, scope.js and settings.js): what each method needs, what it
// sends and what it gives back. That the results are the Lua API's is checked
// against a real Marasi, in frontend/interface-checks/cases/project.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ID, openInterface, refusalOf } from "./testKit.js";

const PAIR = "01980000-0000-7000-8000-000000000001";
const OTHER = "01980000-0000-7000-8000-000000000002";
const PAD = "01980000-0000-7000-8000-00000000000a";
const FINDING = "01980000-0000-7000-8000-00000000000f";
const RETEST = "01980000-0000-7000-8000-000000000010";

// The spec's table.
const METHODS = {
  "traffic:read": {
    traffic: ["list", "get", "count", "get_metadata", "get_note", "highlight_labels"],
    websocket: ["list", "get", "get_by_request", "messages", "message"],
    streams: ["messages", "message"],
  },
  "traffic:write": { traffic: ["set_highlight", "set_metadata", "set_note"] },
  "logbook:read": { logbook: ["list_findings", "get_finding", "list_finding_retests", "get_finding_retest", "list_test_cases", "get_test_case", "get_artifact"] },
  "logbook:write": {
    logbook: [
      ...["create", "update", "delete", "link", "unlink"].flatMap((verb) => [`${verb}_finding`, `${verb}_test_case`]),
      ...["create", "update", "delete", "link", "unlink"].map((verb) => `${verb}_finding_retest`),
      ...["create_finding_artifact", "create_test_case_artifact", "delete_artifact"],
    ],
  },
  "launchpad:read": { launchpad: ["list", "get"] },
  "launchpad:write": { launchpad: ["create", "update", "delete", "link", "unlink", "rename_entry", "move_entries"] },
  "scope:read": { scope: ["rules", "check", "default_policy", "enabled"] },
  "waypoints:read": { waypoints: ["list", "text", "resolve"] },
  "waypoints:write": { waypoints: ["add", "update", "remove", "set_text"] },
};
const GATED = Object.entries(METHODS).flatMap(([permission, names]) => Object.entries(names).flatMap(([space, methods]) => methods.map((method) => ({ permission, space, method }))));

const settled = () => new Promise((resolve) => setImmediate(resolve));
const sentTo = (kit) => kit.client.calls.filter(({ path }) => path !== "/service/status" && path !== "/rigs");
/** Opens one that may do everything, over `routes`. */
async function open(t, routes = {}) {
  const kit = await openInterface({ permissions: Object.keys(METHODS), routes });
  t.after(kit.close);
  return kit;
}

test("each method needs its own permission, and sends nothing without it", async (t) => {
  for (const permission of Object.keys(METHODS)) {
    const kit = await openInterface({ permissions: Object.keys(METHODS).filter((p) => p !== permission) });
    t.after(kit.close);
    for (const { space, method } of GATED.filter((m) => m.permission === permission)) {
      const { code, message } = await refusalOf(kit.marasi[space][method](PAIR, PAIR, "x"));
      assert.deepEqual([code, message], ["permission_denied", `${space}.${method} needs ${permission}`]);
    }
    assert.deepEqual(sentTo(kit), []);
  }
});

test("the SDK has the spec's methods and no more", async (t) => {
  const { marasi } = await open(t);
  for (const space of ["traffic", "websocket", "streams", "logbook", "launchpad", "scope", "waypoints"]) {
    const spec = GATED.filter((m) => m.space === space).map((m) => m.method);
    assert.deepEqual(Object.keys(marasi[space]).sort(), [...spec, ...(["traffic", "websocket", "streams", "logbook", "launchpad"].includes(space) ? ["on"] : [])].sort());
    assert.ok(Object.isFrozen(marasi[space]));
  }
});

test("an id that isn't one reaches no other route", async (t) => {
  const kit = await open(t);
  const calls = [
    ["traffic", ["get", "get_metadata", "get_note", "set_highlight", "set_metadata", "set_note"]],
    ["websocket", ["get", "get_by_request", "messages", "message"]],
    ["streams", ["messages", "message"]],
    ["logbook", [
      "get_finding", "get_artifact", "update_finding", "delete_test_case", "link_finding", "create_finding_artifact", "delete_artifact",
      "list_finding_retests", "get_finding_retest", "create_finding_retest", "update_finding_retest", "delete_finding_retest", "link_finding_retest", "unlink_finding_retest",
    ]],
    ["launchpad", ["get", "update", "delete", "link", "unlink", "rename_entry", "move_entries"]],
  ];
  for (const [space, methods] of calls) {
    for (const method of methods) {
      for (const id of ["../service/stop", `${PAIR}/../../service/stop`, `${PAIR}\n`, "", null, { toString: "x" }, [PAIR]]) {
        assert.equal((await refusalOf(kit.marasi[space][method](id, {}))).code, "invalid_argument", `${space}.${method}(${JSON.stringify(id)})`);
      }
    }
  }
  assert.equal((await refusalOf(kit.marasi.logbook.get_finding_retest(FINDING, "../x"))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.logbook.update_finding_retest(FINDING, "../x", {}))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.logbook.delete_finding_retest(FINDING, "../x"))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.logbook.link_finding_retest(FINDING, "../x", PAIR))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.logbook.link_finding_retest(FINDING, RETEST, "../x"))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.logbook.unlink_finding_retest(FINDING, RETEST, "../x"))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.launchpad.unlink(PAD, "../x"))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.websocket.message(PAIR, "../x"))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.streams.message(PAIR, "../x"))).code, "invalid_argument");
  assert.deepEqual(sentTo(kit), []);
});

test("arguments the Lua API refuses are refused, and say which", async (t) => {
  const kit = await open(t);
  const { traffic, websocket, streams, logbook, launchpad, scope, waypoints } = kit.marasi;
  const wrong = [
    [() => traffic.list({ filter: "x" }), "unknown field filter, not one of: query, q, exclude, exclude_source, as_of, order_by, cursor, direction, limit"],
    [() => traffic.list({ limit: 501 }), "limit must be a whole number from 1 to 500"],
    [() => traffic.list({ direction: "up" }), 'direction must be "forward" or "backward"'],
    [() => traffic.list({ exclude_source: ["chrome"] }), 'each of exclude_source must be "armory" or "launchpad" or "rig"'],
    [() => traffic.list("host = 1"), "options must be an object"],
    [() => websocket.list({ extra: 1 }), "unknown field extra, not one of: cursor, limit"],
    [() => websocket.list({ cursor: "not-a-uuid" }), "cursor must be an id"],
    [() => websocket.list({ limit: 501 }), "limit must be a whole number from 1 to 500"],
    [() => websocket.messages(PAIR, { extra: 1 }), "unknown field extra, not one of: query, q, direction, cursor, limit, payload_prefix"],
    [() => websocket.messages(PAIR, { direction: "request" }), 'direction must be "client" or "server"'],
    [() => websocket.messages(PAIR, { payload_prefix: -1 }), "payload_prefix must be a whole number from 0 to 2147483647"],
    [() => websocket.messages(PAIR, { limit: 0 }), "limit must be a whole number from 1 to 500"],
    [() => streams.messages(PAIR, { extra: 1 }), "unknown field extra, not one of: query, q, direction, cursor, limit"],
    [() => streams.messages(PAIR, { direction: "client" }), 'direction must be "request" or "response"'],
    [() => streams.messages(PAIR, { cursor: "bad" }), "cursor must be an id"],
    [() => streams.messages(PAIR, { limit: 501 }), "limit must be a whole number from 1 to 500"],
    [() => streams.message(PAIR, OTHER, { extra: 1 }), "unknown field extra, not one of: form"],
    [() => streams.message(PAIR, OTHER, { form: "json" }), 'form must be "named" or "protoscope"'],
    [() => traffic.set_highlight(PAIR, 9), "highlight must be a whole number from 1 to 8"],
    [() => traffic.set_metadata(PAIR, [1]), "metadata must be an object"],
    [() => traffic.set_metadata(PAIR, { at: new Map() }), "metadata must hold only what JSON can"],
    [() => logbook.create_finding({ severity: "High" }), "title is required"],
    [() => logbook.update_finding(FINDING, { requests: [PAIR] }), "unknown field requests, not one of: title, severity, cvss_vector, cvss_score, writeup, treatment_plan, test_case_id"],
    [() => logbook.update_finding(FINDING, { title: "" }), "title is required"],
    [() => logbook.create_finding_retest(FINDING, { note: "checked" }), "status is required"],
    [() => logbook.create_finding_retest(FINDING, { status: "" }), "status is required"],
    [() => logbook.update_finding_retest(FINDING, RETEST, { requests: [PAIR] }), "unknown field requests, not one of: status, note, tested_at"],
    [() => logbook.update_finding_retest(FINDING, RETEST, { status: "" }), "status is required"],
    [() => logbook.create_finding_artifact(FINDING, { filename: "a", data: 5 }), "data must be a Uint8Array or a text"],
    [() => logbook.create_finding_artifact(FINDING, { filename: "a", mime_type: "a\r\nb", data: "x" }), "mime_type must be plain text"],
    [() => launchpad.create({}), "name is required"],
    [() => launchpad.move_entries(PAD, { request_ids: [] }), "request_ids must name at least one"],
    [() => scope.check(5), "url must be a text"],
    [() => waypoints.resolve(5), "target must be a text"],
    [() => waypoints.add(5, "10.0.0.5"), "hostname must be a text"],
    [() => waypoints.add("", "10.0.0.5"), "hostname is required"],
    [() => waypoints.add("app.internal", 5), "override must be a text"],
    [() => waypoints.add("app.internal", ""), "override is required"],
    [() => waypoints.update(5, "10.0.0.5"), "hostname must be a text"],
    [() => waypoints.update("", "10.0.0.5"), "hostname is required"],
    [() => waypoints.update("app.internal", ""), "override is required"],
    [() => waypoints.remove(5), "hostname must be a text"],
    [() => waypoints.remove(""), "hostname is required"],
    [() => waypoints.set_text(5), "text must be a text"],
    [() => waypoints.set_text(null), "text must be a text"],
  ];
  for (const [call, message] of wrong) assert.deepEqual(await refusalOf(call()), { code: "invalid_argument", message });
  assert.deepEqual(sentTo(kit), []);
});

test("traffic.list and traffic.count accept exclude_source rig", async (t) => {
  const kit = await open(t, {
    "GET /traffic": { items: [], next_cursor: null, prev_cursor: null, as_of: null, index: { complete: true } },
    "GET /traffic/count": { count: 0, capped: false, index: { complete: true } },
  });
  await kit.marasi.traffic.list({ query: 'method = "GET"', exclude_source: ["armory", "rig"], limit: 10 });
  assert.deepEqual(sentTo(kit).at(-1).query, { q: 'method = "GET"', exclude_source: ["armory", "rig"], limit: 10 });
  await kit.marasi.traffic.count({ exclude_source: ["rig"] });
  assert.deepEqual(sentTo(kit).at(-1).query, { exclude_source: ["rig"] });
});

test("every call carries both tokens", async (t) => {
  const kit = await open(t, { "GET /scope": { enabled: true, default: "out", rules: [] } });
  assert.equal(await kit.marasi.scope.default_policy(), "out");
  assert.deepEqual(sentTo(kit)[0].headers, { "X-Marasi-Project-Token": "run.1", "X-Marasi-Rig-Token": "ext.1" });
});

test("a pair's raw messages are its bytes, and a missing response has none", async (t) => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  const half = { requested_at: "2026-12-28T10:00:00.123456789+04:00" };
  const kit = await open(t, {
    [`GET /traffic/${PAIR}`]: { id: PAIR, metadata: { a: 1 }, request: { ...half, raw: Buffer.from(bytes).toString("base64") }, response: { status_code: -1, raw: null, responded_at: null } },
  });
  const { request, response } = await kit.marasi.traffic.get(PAIR);
  assert.ok(request.raw instanceof Uint8Array);
  assert.deepEqual(request.raw, bytes);
  assert.equal(request.requested_at, "2026-12-28T06:00:00.123456789Z");
  assert.deepEqual([response.raw, response.metadata, response.responded_at], [new Uint8Array(), { a: 1 }, null]);
});

test("clearing a note needs no note, but does need the pair", async (t) => {
  const kit = await open(t, { [`GET /traffic/${PAIR}`]: { id: PAIR, note: "" } });
  assert.equal(await kit.marasi.traffic.set_note(PAIR, null), null);
  assert.equal((await refusalOf(kit.marasi.traffic.set_note(OTHER, ""))).code, "not_found");
  assert.equal(await kit.marasi.traffic.get_note(PAIR), null);
});

test("a highlight on a pair that is gone is refused", async (t) => {
  const kit = await open(t, { "POST /traffic/bulk/highlight": { count: 0 } });
  assert.equal((await refusalOf(kit.marasi.traffic.set_highlight(PAIR, 3))).code, "not_found");
  assert.equal(kit.client.calls.some(({ path }) => path.includes("bulk")), false);
});

test("an artifact's bytes survive both ways, and a text goes as UTF-8", async (t) => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => 255 - i);
  const sent = [];
  const meta = { id: PAIR, filename: "a.bin", mime_type: "image/png", size: 256, finding_id: FINDING, test_case_id: null, created_at: "2026-12-28T10:00:00Z" };
  const kit = await open(t, {
    [`POST /finding/${FINDING}/artifact`]: (query, body) => (sent.push([query, body]), meta),
    [`GET /artifact/${PAIR}`]: meta,
    [`GET /artifact/${PAIR}/content`]: () => sent[0][1],
  });
  const { logbook } = kit.marasi;
  assert.deepEqual(await logbook.create_finding_artifact(FINDING, { filename: "a.bin", mime_type: "image/png", data: bytes }), meta);
  assert.deepEqual(sent[0], [{ filename: "a.bin" }, bytes]);
  assert.deepEqual(await logbook.get_artifact(PAIR), { ...meta, data: bytes });
  // A view on part of a larger buffer sends that part only.
  await logbook.create_finding_artifact(FINDING, { filename: "b", data: bytes.subarray(2, 4) });
  await logbook.create_finding_artifact(FINDING, { filename: "c", data: "é" });
  assert.deepEqual(sent.slice(1).map(([, body]) => [...body]), [[253, 252], [0xc3, 0xa9]]);
});

test("only null and \"\" take a finding out of its test case", async (t) => {
  const bodies = [];
  const kit = await open(t, { [`POST /finding/${FINDING}`]: (_, body) => (bodies.push(body), { id: FINDING }) });
  for (const given of [{ test_case_id: null }, { test_case_id: "" }, { test_case_id: undefined, title: null, writeup: "" }]) await kit.marasi.logbook.update_finding(FINDING, given);
  assert.deepEqual(bodies, [{ test_case_id: null }, { test_case_id: null }, { writeup: "" }]);
});

test("finding retests follow the Lua shape across reads, writes, links, and get_finding", async (t) => {
  const pairSummary = { id: PAIR, requested_at: "2026-12-28T10:00:00+04:00", responded_at: "2026-12-28T10:00:01+04:00", status_code: 200 };
  const rawRetest = {
    id: RETEST,
    finding_id: FINDING,
    status: "Fixed",
    note: "Verified patch",
    tested_at: "2026-12-29T12:00:00+04:00",
    created_at: "2026-12-29T12:01:00+04:00",
  };
  const rawFullRetest = { ...rawRetest, items: [pairSummary] };
  const rawFinding = {
    id: FINDING,
    test_case_id: null,
    title: "XSS",
    severity: "High",
    cvss_vector: "",
    cvss_score: 0,
    writeup: "",
    treatment_plan: "",
    created_at: "2026-12-28T10:00:00+04:00",
    items: [pairSummary],
    artifacts: [],
    retests: [rawFullRetest],
  };
  const seen = [];
  const kit = await open(t, {
    "GET /finding": { items: [rawFinding] },
    [`GET /finding/${FINDING}`]: rawFinding,
    [`GET /finding/${FINDING}/retest`]: { items: [rawFullRetest] },
    [`GET /finding/${FINDING}/retest/${RETEST}`]: rawFullRetest,
    [`POST /finding/${FINDING}/retest`]: (_, body) => (seen.push(["create", body]), rawRetest),
    [`POST /finding/${FINDING}/retest/${RETEST}`]: (_, body) => (seen.push(["update", body]), rawRetest),
    [`DELETE /finding/${FINDING}/retest/${RETEST}`]: () => (seen.push(["delete"]), {}),
    [`POST /finding/${FINDING}/retest/${RETEST}/traffic`]: (_, body) => (seen.push(["link", body]), {}),
    [`DELETE /finding/${FINDING}/retest/${RETEST}/traffic/${PAIR}`]: () => (seen.push(["unlink"]), {}),
  });
  const { logbook } = kit.marasi;
  const expectedSummary = {
    id: PAIR,
    requested_at: "2026-12-28T06:00:00Z",
    responded_at: "2026-12-28T06:00:01Z",
    status_code: 200,
    client_protocol: "http/1.1",
    origin_protocol: "http/1.1",
  };
  const expectedRetest = {
    id: RETEST,
    finding_id: FINDING,
    status: "Fixed",
    note: "Verified patch",
    tested_at: "2026-12-29T08:00:00Z",
    created_at: "2026-12-29T08:01:00Z",
  };
  const expectedFullRetest = { ...expectedRetest, items: [expectedSummary] };

  const [listed] = await logbook.list_findings();
  assert.equal("retests" in listed, false);
  const full = await logbook.get_finding(FINDING);
  assert.deepEqual(full.retests, [expectedFullRetest]);
  assert.deepEqual(await logbook.list_finding_retests(FINDING), [expectedFullRetest]);
  assert.deepEqual(await logbook.get_finding_retest(FINDING, RETEST), expectedFullRetest);
  assert.deepEqual(await logbook.create_finding_retest(FINDING, { status: "Fixed", note: "Verified patch", tested_at: "2026-12-29T08:00:00Z", requests: [PAIR] }), expectedRetest);
  assert.deepEqual(await logbook.update_finding_retest(FINDING, RETEST, { note: "Updated", status: null }), expectedRetest);
  assert.equal(await logbook.link_finding_retest(FINDING, RETEST, PAIR), null);
  assert.equal(await logbook.unlink_finding_retest(FINDING, RETEST, PAIR), null);
  assert.equal(await logbook.delete_finding_retest(FINDING, RETEST), null);
  assert.deepEqual(seen, [
    ["create", { status: "Fixed", note: "Verified patch", tested_at: "2026-12-29T08:00:00Z", requests: [PAIR] }],
    ["update", { note: "Updated" }],
    ["link", { id: PAIR }],
    ["unlink"],
    ["delete"],
  ]);
});

test("a url is in scope while the switch is off, whatever the rules say", async (t) => {
  const answer = { in_scope: false, scope_enabled: true, rule: { id: 4 } };
  const kit = await open(t, { "POST /scope/check": () => answer });
  assert.deepEqual(await kit.marasi.scope.check("example.com"), [false, 4]);
  answer.scope_enabled = false;
  assert.deepEqual(await kit.marasi.scope.check("example.com"), [true, null]);
});

test("waypoints reads, resolves chains and IPv6, and writes return {items, text}", async (t) => {
  const state = {
    items: [
      { hostname: "api.internal", override: "lab-box" },
      { hostname: "app.internal", override: "10.0.0.5" },
      { hostname: "app.internal:443", override: "lab-box:8443" },
      { hostname: "ipv6-bare.internal", override: "0:0:0:0:0:0:0:1" },
      { hostname: "ipv6-port.internal:443", override: "[2001:0db8::1]:9443" },
      { hostname: "lab-box", override: "10.0.0.9" },
      { hostname: "lab-box:8443", override: "127.0.0.1:8443" },
    ],
    text: "# lab\n10.0.0.9 lab-box\n",
  };
  const seen = [];
  const kit = await open(t, {
    "GET /waypoint": () => state,
    "POST /waypoint": (_, body) => (seen.push(["add", body]), { items: [...state.items, body], text: `${state.text}${body.override} ${body.hostname}\n` }),
    "POST /waypoint/update": (_, body) => (seen.push(["update", body]), { items: state.items, text: "# updated\n" }),
    "DELETE /waypoint": (_, body) => (seen.push(["remove", body]), { items: [], text: "" }),
    "PUT /waypoint/text": (_, body) => (seen.push(["set_text", body]), { items: [], text: body.text }),
  });
  const { waypoints } = kit.marasi;

  assert.deepEqual(await waypoints.list(), state.items);
  assert.equal(await waypoints.text(), state.text);

  // Case-insensitive, exact host:port beats host-only per hop, multi-hop chaining, port preservation.
  assert.equal(await waypoints.resolve("APP.INTERNAL:443"), "127.0.0.1:8443");
  assert.equal(await waypoints.resolve("app.internal:80"), "10.0.0.5:80");
  assert.equal(await waypoints.resolve("app.internal"), "10.0.0.5");
  assert.equal(await waypoints.resolve("api.internal:8080"), "10.0.0.9:8080");
  assert.equal(await waypoints.resolve("api.internal"), "10.0.0.9");
  assert.equal(await waypoints.resolve("ipv6-bare.internal"), "::1");
  assert.equal(await waypoints.resolve("ipv6-bare.internal:443"), "[::1]:443");
  assert.equal(await waypoints.resolve("ipv6-port.internal:443"), "[2001:db8::1]:9443");
  assert.equal(await waypoints.resolve("unknown.internal:443"), null);
  assert.equal(await waypoints.resolve(""), null);
  assert.equal(await waypoints.resolve("https://app.internal"), null);
  assert.equal(await waypoints.resolve("app.internal:99999"), null);
  assert.equal(await waypoints.resolve("1.2.3.4::1"), null);
  assert.equal(await waypoints.resolve("1.2.3.4::"), null);
  assert.equal(await waypoints.resolve("[1.2.3.4::1]:443"), null);

  // Writes send exact routes/bodies and return {items, text}.
  const added = await waypoints.add("new.internal", "10.0.0.20");
  assert.equal(added.items.at(-1).hostname, "new.internal");
  assert.match(added.text, /10\.0\.0\.20 new\.internal/);
  assert.deepEqual(await waypoints.update("app.internal", "10.0.0.6"), { items: state.items, text: "# updated\n" });
  assert.deepEqual(await waypoints.remove("app.internal"), { items: [], text: "" });
  assert.deepEqual(await waypoints.set_text(""), { items: [], text: "" });
  assert.deepEqual(seen, [
    ["add", { hostname: "new.internal", override: "10.0.0.20" }],
    ["update", { hostname: "app.internal", override: "10.0.0.6" }],
    ["remove", { hostname: "app.internal" }],
    ["set_text", { text: "" }],
  ]);
});

test("a setting has to be declared", async (t) => {
  const kit = await openInterface({ routes: { [`GET /rigs/${ID}`]: { id: ID, settings: { limit: 5, "": 1 } } } });
  t.after(kit.close);
  assert.equal(await kit.marasi.settings.get("limit"), 5);
  for (const key of ["constructor", "__proto__", "other"]) assert.equal((await refusalOf(kit.marasi.settings.get(key))).code, "unknown_setting");
});

test("traffic.on forwards only what was subscribed to", async (t) => {
  const kit = await open(t);
  const got = [];
  const stop = kit.marasi.traffic.on("response", (data) => got.push(data));
  kit.marasi.traffic.on("note.updated", (data) => got.push(data));
  await kit.marasi.log("in order");
  assert.equal(kit.service.listeners("traffic.request"), 0);
  kit.service.emit("traffic.request", { id: PAIR });
  kit.service.emit("traffic.response", { id: PAIR, status_code: 200 });
  kit.service.emit("note.updated", { id: PAIR, note: "n" });
  await kit.marasi.log("in order");
  assert.deepEqual(got, [{ id: PAIR, status_code: 200 }, { id: PAIR, note: "n" }]);
  stop();
  await kit.marasi.log("in order");
  assert.equal(kit.service.listeners("traffic.response"), 0);
});

test("a subscription that is refused says why, every time", async (t) => {
  const kit = await openInterface({ permissions: ["traffic:read"] });
  t.after(kit.close);
  const errors = [];
  kit.win.console.error = (err) => errors.push(err.code);
  for (let i = 0; i < 2; i++) {
    kit.marasi.traffic.on("project.opened", () => {})();
    await kit.marasi.log("in order");
  }
  kit.summary.permissions = [];
  await kit.extensions.reload();
  kit.marasi.traffic.on("request", () => {});
  await kit.marasi.log("in order");
  assert.deepEqual(errors, ["unknown_event", "unknown_event", "permission_denied"]);
  assert.equal(kit.service.listeners("traffic.request"), 0);
});

test("nothing of another project is forwarded while the app still shows this one", async (t) => {
  const kit = await open(t);
  const got = [];
  kit.marasi.traffic.on("request", ({ id }) => got.push(id));
  await kit.marasi.log("in order");
  kit.service.emit("project.opened", { project: "/p/two.marasi" });
  kit.service.emit("traffic.request", { id: "theirs" });
  kit.service.emit("project.opened", { project: kit.status.project });
  kit.service.emit("traffic.request", { id: "ours" });
  await kit.marasi.log("in order");
  await settled();
  assert.deepEqual(got, ["ours"]);
});

test("marasi.info is populated before ready() resolves and stays read-only", async (t) => {
  const kit = await openInterface({
    app: { apiLevel: () => 2 },
    handOver: false,
  });
  t.after(kit.close);
  kit.summary.version = "2.3.4";
  kit.summary.development = true;
  await kit.extensions.reload();

  kit.hand();
  await kit.marasi.ready();
  assert.deepEqual(
    { ...kit.marasi.info },
    {
      rig_id: ID,
      package_id: "tfkr/archive",
      rig_version: "2.3.4",
      api_level: 2,
      development: true,
      project_name: "one",
    },
  );
  assert.throws(() => {
    kit.marasi.info.project_name = "hacked";
  }, TypeError);

  // Live update when development flag clears on the same digest.
  kit.summary.development = false;
  await kit.extensions.reload();
  await kit.marasi.log("in order");
  assert.equal(kit.marasi.info.development, false);
});

test("traffic.highlight_labels returns the open project's labels 1..8 and requires traffic:read", async (t) => {
  const kit = await openInterface({ permissions: ["traffic:read"] });
  t.after(kit.close);
  kit.highlights.set([
    { number: 1, label: "Auth" },
    { number: 2, label: "Orange" },
    { number: 3, label: "IDOR" },
    { number: 4, label: "Green" },
    { number: 5, label: "Cyan" },
    { number: 6, label: "Blue" },
    { number: 7, label: "Purple" },
    { number: 8, label: "Pink" },
  ]);
  assert.deepEqual(await kit.marasi.traffic.highlight_labels(), {
    1: "Auth",
    2: "Orange",
    3: "IDOR",
    4: "Green",
    5: "Cyan",
    6: "Blue",
    7: "Purple",
    8: "Pink",
  });

  kit.summary.permissions = [];
  await kit.extensions.reload();
  assert.equal((await refusalOf(kit.marasi.traffic.highlight_labels())).code, "permission_denied");
});

test("settings.get_all reads all declared settings and settings.on_change fires on own settings changes", async (t) => {
  let current = { limit: 5, mode: "fast", enabled: true };
  const kit = await openInterface({
    routes: { [`GET /rigs/${ID}`]: () => ({ id: ID, settings: { ...current } }) },
  });
  t.after(kit.close);

  assert.deepEqual(await kit.marasi.settings.get_all(), { limit: 5, mode: "fast", enabled: true });

  const heard = [];
  const off = kit.marasi.settings.on_change((next) => heard.push(next));
  await kit.marasi.log("in order");

  // Unrelated document events are ignored.
  kit.service.emit("document.updated", { owner_type: "rig", owner_id: "other", kind: "marasi.settings" });
  kit.service.emit("document.updated", { owner_type: "rig", owner_id: ID, kind: "notes" });
  kit.service.emit("rig.library.settings.updated", { package_id: "tfkr/other" });

  // Own marasi.settings doc update triggers on_change with fresh effective settings.
  current = { limit: 20, mode: "thorough", enabled: false };
  kit.service.emit("document.updated", { owner_type: "rig", owner_id: ID, kind: "marasi.settings" });
  await settled();
  await kit.marasi.log("in order");
  assert.deepEqual(heard, [{ limit: 20, mode: "thorough", enabled: false }]);

  // Library settings update for this package also triggers on_change.
  current = { limit: 50, mode: "thorough", enabled: false };
  kit.service.emit("rig.library.settings.updated", { package_id: "tfkr/archive" });
  await settled();
  await kit.marasi.log("in order");
  assert.deepEqual(heard, [
    { limit: 20, mode: "thorough", enabled: false },
    { limit: 50, mode: "thorough", enabled: false },
  ]);

  off();
  await kit.marasi.log("in order");
  assert.equal(kit.service.listeners("document.updated"), 0);
});

test("logbook.on and launchpad.on forward live SSE events and enforce read permissions", async (t) => {
  const kit = await openInterface({ permissions: ["logbook:read", "launchpad:read"] });
  t.after(kit.close);

  const got = [];
  const offFinding = kit.marasi.logbook.on("finding.created", (d) => got.push(["finding.created", d]));
  const offTestCase = kit.marasi.logbook.on("test_case.updated", (d) => got.push(["test_case.updated", d]));
  const offRetest = kit.marasi.logbook.on("finding.retest.created", (d) => got.push(["finding.retest.created", d]));
  const offArtifact = kit.marasi.logbook.on("artifact.deleted", (d) => got.push(["artifact.deleted", d]));
  const offPad = kit.marasi.launchpad.on("created", (d) => got.push(["launchpad.created", d]));
  const offMoved = kit.marasi.launchpad.on("entries_moved", (d) => got.push(["launchpad.entries_moved", d]));
  await kit.marasi.log("in order");

  kit.service.emit("finding.created", { id: "f1", title: "IDOR" });
  kit.service.emit("test-case.updated", { id: "t1", title: "Auth" });
  kit.service.emit("finding.retest.created", { id: "r1", finding_id: "f1", status: "Fixed" });
  kit.service.emit("artifact.deleted", { id: "a1" });
  kit.service.emit("launchpad.created", { id: "l1", name: "Auth", description: "" });
  kit.service.emit("launchpad.entries_moved", { source_launchpad_id: "l1", target_launchpad_id: "l1", request_ids: ["p1"] });
  await kit.marasi.log("in order");

  assert.deepEqual(got, [
    ["finding.created", { id: "f1", title: "IDOR" }],
    ["test_case.updated", { id: "t1", title: "Auth" }],
    ["finding.retest.created", { id: "r1", finding_id: "f1", status: "Fixed" }],
    ["artifact.deleted", { id: "a1" }],
    ["launchpad.created", { id: "l1", name: "Auth", description: "" }],
    ["launchpad.entries_moved", { source_launchpad_id: "l1", target_launchpad_id: "l1", request_ids: ["p1"] }],
  ]);

  for (const off of [offFinding, offTestCase, offRetest, offArtifact, offPad, offMoved]) off();
  await kit.marasi.log("in order");
  assert.equal(kit.service.listeners("finding.created"), 0);
  assert.equal(kit.service.listeners("test-case.updated"), 0);
  assert.equal(kit.service.listeners("launchpad.created"), 0);

  // Without permissions, subscriptions are refused.
  const errors = [];
  kit.win.console.error = (err) => errors.push(err.code);
  kit.summary.permissions = [];
  await kit.extensions.reload();
  kit.marasi.logbook.on("finding.created", () => {});
  kit.marasi.launchpad.on("created", () => {});
  await kit.marasi.log("in order");
  assert.deepEqual(errors, ["permission_denied", "permission_denied"]);
});

test("websocket reads normalize timestamps and payloads, support payload_prefix and direction, and forward live events", async (t) => {
  const CONN = "01980000-0000-7000-8000-0000000000aa";
  const MSG1 = "01980000-0000-7000-8000-0000000000b1";
  const MSG2 = "01980000-0000-7000-8000-0000000000b2";
  const bin = Uint8Array.from({ length: 256 }, (_, i) => i);
  const rawConn = {
    id: CONN,
    request_id: PAIR,
    state: "closed",
    transport: "wss",
    host: "ws.example.com",
    path: "/chat",
    started_at: "2027-01-02T10:00:00.25+04:00",
    closed_at: "2027-01-02T10:05:00+04:00",
    close_code: 1000,
    close_reason: "normal",
    deflate: { server_no_context_takeover: true, client_no_context_takeover: false, server_max_window_bits: 15, client_max_window_bits: 15 },
    removed_extensions: ["permessage-bzip2"],
    message_count: 2,
  };
  const rawMsg = {
    id: MSG1,
    connection_id: CONN,
    request_id: PAIR,
    direction: "server",
    opcode: 2,
    frame_count: 1,
    compressed: false,
    payload: Buffer.from(bin).toString("base64"),
    is_binary: true,
    created_at: "2027-01-02T10:01:00.123456+04:00",
    metadata: { tag: "bin" },
  };
  const kit = await open(t, {
    "GET /websocket": () => ({ items: [rawConn], next_cursor: null }),
    [`GET /websocket/${CONN}`]: () => rawConn,
    [`GET /traffic/${PAIR}/websocket`]: () => rawConn,
    [`GET /websocket/${CONN}/message`]: (query) => {
      if (query.payload_prefix !== undefined) {
        const pref = Number(query.payload_prefix);
        return {
          items: [{ ...rawMsg, payload: Buffer.from(bin.slice(0, pref)).toString("base64"), payload_size: bin.length, payload_truncated: bin.length > pref }],
          next_cursor: MSG2,
          index: { complete: true },
        };
      }
      return { items: [rawMsg], next_cursor: null, index: { complete: true } };
    },
    [`GET /websocket/${CONN}/message/${MSG1}`]: () => rawMsg,
  });
  const { websocket } = kit.marasi;

  const expectedConn = { ...rawConn, started_at: "2027-01-02T06:00:00.25Z", closed_at: "2027-01-02T06:05:00Z" };
  assert.deepEqual(await websocket.list({ limit: 10, cursor: CONN }), { items: [expectedConn], next_cursor: null });
  assert.deepEqual(sentTo(kit).at(-1).query, { limit: 10, cursor: CONN });
  assert.deepEqual(await websocket.get(CONN), expectedConn);
  assert.deepEqual(await websocket.get_by_request(PAIR), expectedConn);

  const page = await websocket.messages(CONN, { query: 'direction = "server"', direction: "server", limit: 20 });
  assert.deepEqual(sentTo(kit).at(-1).query, { q: 'direction = "server"', direction: "server", limit: 20 });
  assert.equal(page.items.length, 1);
  assert.ok(page.items[0].payload instanceof Uint8Array);
  assert.deepEqual(page.items[0].payload, bin);
  assert.equal(page.items[0].created_at, "2027-01-02T06:01:00.123456Z");
  assert.equal("payload_size" in page.items[0], false);
  assert.equal("payload_truncated" in page.items[0], false);

  const prefixed = await websocket.messages(CONN, { q: "bin", payload_prefix: 4 });
  assert.deepEqual(sentTo(kit).at(-1).query, { q: "bin", payload_prefix: 4 });
  assert.deepEqual(prefixed.items[0].payload, bin.slice(0, 4));
  assert.equal(prefixed.items[0].payload_size, 256);
  assert.equal(prefixed.items[0].payload_truncated, true);
  assert.equal(prefixed.next_cursor, MSG2);

  const zeroPrefixed = await websocket.messages(CONN, { payload_prefix: 0 });
  assert.deepEqual(sentTo(kit).at(-1).query, { payload_prefix: 0 });
  assert.deepEqual(zeroPrefixed.items[0].payload, new Uint8Array());
  assert.equal(zeroPrefixed.items[0].payload_size, 256);
  assert.equal(zeroPrefixed.items[0].payload_truncated, true);

  const full = await websocket.message(CONN, MSG1);
  assert.deepEqual(full.payload, bin);
  assert.equal("payload_size" in full, false);

  // Live events: opened, message (with base64 -> Uint8Array), closed.
  const heard = [];
  const offOpened = websocket.on("opened", (d) => heard.push(["opened", d]));
  const offMessage = websocket.on("message", (d) => heard.push(["message", d]));
  const offClosed = websocket.on("closed", (d) => heard.push(["closed", d]));
  await kit.marasi.log("in order");

  kit.service.emit("websocket.opened", { ...rawConn, state: "open", closed_at: null });
  kit.service.emit("websocket.message", {
    ...rawMsg,
    payload: Buffer.from("hello").toString("base64"),
    payload_size: 1024,
    payload_truncated: true,
  });
  kit.service.emit("websocket.closed", rawConn);
  await kit.marasi.log("in order");

  assert.equal(heard.length, 3);
  assert.equal(heard[0][0], "opened");
  assert.equal(heard[0][1].state, "open");
  assert.equal(heard[1][0], "message");
  assert.ok(heard[1][1].payload instanceof Uint8Array);
  assert.equal(Buffer.from(heard[1][1].payload).toString("utf8"), "hello");
  assert.equal(heard[1][1].payload_size, 1024);
  assert.equal(heard[1][1].payload_truncated, true);
  assert.equal(heard[2][0], "closed");
  assert.equal(heard[2][1].close_code, 1000);

  for (const off of [offOpened, offMessage, offClosed]) off();
  await kit.marasi.log("in order");
  assert.equal(kit.service.listeners("websocket.opened"), 0);
  assert.equal(kit.service.listeners("websocket.message"), 0);
  assert.equal(kit.service.listeners("websocket.closed"), 0);

  // Permission enforcement on websocket.on.
  const errors = [];
  kit.win.console.error = (err) => errors.push(err.code);
  kit.summary.permissions = [];
  await kit.extensions.reload();
  websocket.on("message", () => {});
  await kit.marasi.log("in order");
  assert.deepEqual(errors, ["permission_denied"]);
});

test("streams reads normalize timestamps, payloads, text/form, and forward live stream_message events", async (t) => {
  const MSG1 = "01980000-0000-7000-8000-0000000000c1";
  const MSG2 = "01980000-0000-7000-8000-0000000000c2";
  const bytes = Uint8Array.from([0x0a, 0x05, 0x68, 0x65, 0x6c, 0x6c, 0x6f]);
  const rawMsg = {
    id: MSG1,
    pair_id: PAIR,
    direction: "response",
    framing: "grpc",
    flags: 0,
    payload: Buffer.from(bytes).toString("base64"),
    compressed: false,
    created_at: "2027-01-02T11:00:00.5+04:00",
    metadata: { codec: "proto" },
  };
  const kit = await open(t, {
    [`GET /stream/${PAIR}/message`]: () => ({ items: [rawMsg], next_cursor: MSG2, index: { complete: true } }),
    [`GET /stream/${PAIR}/message/${MSG1}`]: (query) => ({
      ...rawMsg,
      text: query.form === "protoscope" ? '1: {"hello"}' : 'msg: "hello"',
      form: query.form ?? "named",
    }),
  });
  const { streams } = kit.marasi;

  const page = await streams.messages(PAIR, { query: 'framing = "grpc"', direction: "response", cursor: MSG1, limit: 25 });
  assert.deepEqual(sentTo(kit).at(-1).query, { q: 'framing = "grpc"', direction: "response", cursor: MSG1, limit: 25 });
  assert.equal(page.items.length, 1);
  assert.ok(page.items[0].payload instanceof Uint8Array);
  assert.deepEqual(page.items[0].payload, bytes);
  assert.equal(page.items[0].created_at, "2027-01-02T07:00:00.5Z");
  assert.equal(page.next_cursor, MSG2);
  assert.deepEqual(page.index, { complete: true });

  const named = await streams.message(PAIR, MSG1);
  assert.deepEqual(sentTo(kit).at(-1).query, {});
  assert.equal(named.text, 'msg: "hello"');
  assert.equal(named.form, "named");
  assert.deepEqual(named.payload, bytes);

  const proto = await streams.message(PAIR, MSG1, { form: "protoscope" });
  assert.deepEqual(sentTo(kit).at(-1).query, { form: "protoscope" });
  assert.equal(proto.text, '1: {"hello"}');
  assert.equal(proto.form, "protoscope");

  // Live stream_message events: full bytes, empty bytes, and truncated (payload: null).
  const heard = [];
  const off = streams.on("message", (d) => heard.push(d));
  await kit.marasi.log("in order");

  kit.service.emit("stream_message", { ...rawMsg, payload_truncated: false });
  kit.service.emit("stream_message", { ...rawMsg, id: MSG2, payload: "", payload_truncated: false });
  kit.service.emit("stream_message", { ...rawMsg, id: MSG2, payload: null, payload_truncated: true });
  await kit.marasi.log("in order");

  assert.equal(heard.length, 3);
  assert.ok(heard[0].payload instanceof Uint8Array);
  assert.deepEqual(heard[0].payload, bytes);
  assert.equal(heard[0].payload_truncated, false);
  assert.ok(heard[1].payload instanceof Uint8Array);
  assert.deepEqual(heard[1].payload, new Uint8Array());
  assert.equal(heard[1].payload_truncated, false);
  assert.equal(heard[2].payload, null);
  assert.equal(heard[2].payload_truncated, true);

  off();
  await kit.marasi.log("in order");
  assert.equal(kit.service.listeners("stream_message"), 0);

  // Permission enforcement on streams.on.
  const errors = [];
  kit.win.console.error = (err) => errors.push(err.code);
  kit.summary.permissions = [];
  await kit.extensions.reload();
  streams.on("message", () => {});
  await kit.marasi.log("in order");
  assert.deepEqual(errors, ["permission_denied"]);
});
