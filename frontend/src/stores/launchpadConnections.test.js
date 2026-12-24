// Launch connections at the Launchpad's main seam: the real store over the
// real API mapping and a fake service client that keeps connections as
// Marasi does (service/launch_connection.go).
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { createLaunchpadApi, toConnection } from "./launchpadApi.js";
import { connectionOf, createLaunchpadStore, httpsOf, offersSent, sendOf, sendProblemOf } from "./createLaunchpadStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { superseded } from "../lib/service/errors.js";

const base64 = (text) => Buffer.from(text).toString("base64");
const textOf = (id) => `GET /${id} HTTP/1.1\r\nHost: ${id}.test\r\n\r\n`;
const H2 = "GET /h2 HTTP/2\nHost: h2.test\n\n";

// Launchpads lp1 and lp2, each with one plain entry over http, "a" and "b".
// `entries` adds more: { id: { lp, metadata, scheme } }. `marasi.conns` are the
// service's connections, open and closed.
function setup({ entries = {}, conns = [], routes = {}, advanced = true } = {}) {
  const all = { a: { lp: "lp1" }, b: { lp: "lp2" }, ...entries };
  const marasi = { conns: conns.map((conn) => ({ ...conn })), chooses: null };
  const find = (id) => marasi.conns.find((conn) => conn.id === id);
  let opened = 0;
  let launches = 0;
  const base = {
    "GET /launchpad": { items: ["lp1", "lp2"].map((id) => ({ id, name: id, entry_count: 1 })) },
    "GET /launch": { items: [] },
    "GET /launch/connection": () => ({ items: marasi.conns.filter((conn) => conn.state === "open") }),
    "POST /launch/connection": (_, { host, port, tls, sni, alpn, protocol, name }) => {
      const id = `c${++opened}`;
      const conn = { id, name: name || id, host, port: port ?? (tls ? 443 : 80), tls, state: "open", opened_at: "2026-12-24T10:00:00Z" };
      if (sni) conn.sni = sni;
      if (alpn) Object.assign(conn, { alpn, negotiated_alpn: marasi.chooses ?? "" });
      if (protocol) conn.protocol = protocol;
      marasi.conns.push(conn);
      return { ...conn };
    },
  };
  for (const lp of ["lp1", "lp2"]) {
    const items = Object.keys(all).filter((id) => all[id].lp === lp);
    base[`GET /launchpad/${lp}`] = { items: items.map((id, i) => ({ id, number: i + 1, status_code: 200 })) };
    base[`POST /launchpad/${lp}/launch`] = () => ({ launch_id: `launched-${++launches}`, status: "pending" });
  }
  for (const [id, { metadata = {}, scheme = "http" }] of Object.entries(all)) {
    base[`GET /traffic/${id}`] = { id, metadata, request: { scheme, host: `${id}.test`, raw: base64(textOf(id)) }, response: { status_code: 200, raw: "" } };
  }
  const client = fakeServiceClient({ ...base, ...routes });
  // The single-connection routes, for any id.
  const { get: read, post } = client;
  client.get = (path, query) => {
    const conn = find(path.split("/launch/connection/")[1]);
    return conn && !routes[`GET ${path}`] ? Promise.resolve({ ...conn }) : read(path, query);
  };
  client.post = (path, body) => {
    const [, id] = /^\/launch\/connection\/([^/]+)\/close$/.exec(path) ?? [];
    if (!id || routes[`POST ${path}`]) return post(path, body);
    client.calls.push({ method: "POST", path });
    return Promise.resolve({ ...close(id, "user") });
  };
  const store = createLaunchpadStore(createLaunchpadApi(client), { advanced: writable(advanced) });
  // Marasi closes connection `id`, with or without the app hearing of it.
  function close(id, reason) {
    return Object.assign(find(id), { state: "closed", reason, closed_at: "2026-12-24T10:01:00Z" });
  }
  const closed = (id, reason) => store.onLaunchConnection(toConnection(close(id, reason)));
  const bodies = (suffix) => client.calls.filter((call) => call.method === "POST" && call.path.endsWith(suffix)).map((call) => call.body);
  return {
    store,
    client,
    marasi,
    close,
    closed,
    launched: () => bodies("/launch"),
    opens: () => bodies("/launch/connection"),
    // What the app lists: [name, state] in order.
    listed: () => get(store).connections.map((conn) => [conn.Name, conn.State]),
    on: (lp) => connectionOf(get(store), lp)?.ID ?? null,
    problem: (lp) => sendProblemOf(get(store), lp)?.text ?? null,
  };
}

test("Connect opens a socket to where the draft would go, and launches name only it", async () => {
  const { store, opens, launched, on, listed } = setup();
  await store.populate();
  await store.connect("lp1");
  assert.deepEqual(opens(), [{ host: "a.test", tls: false, name: "a.test:80" }]);
  assert.equal(on("lp1"), "c1");
  assert.deepEqual(listed(), [["a.test:80", "open"]]);
  await store.launch("lp1");
  store.setView("lp1", "raw");
  store.setSend("lp1", { wait: "50" });
  await store.launch("lp1");
  assert.deepEqual(launched(), [
    { raw: base64(textOf("a")), connection_id: "c1" },
    { raw: base64(textOf("a")), mode: "raw", read_timeout_ms: 50, connection_id: "c1" },
  ]);
});

test("Connect opens HTTP/2 for an HTTP/2 request sent as HTTP, and a plain socket with ALPN for a raw one", async () => {
  const { store, opens } = setup();
  await store.populate();
  store.setTarget("lp1", "https://10.0.0.5:9443/");
  store.setSend("lp1", { sni: "front.test", alpn: "h2" });
  store.updateDraft("lp1", H2);
  await store.connect("lp1");
  store.useConnection("lp1", null);
  store.setView("lp1", "raw");
  await store.connect("lp1");
  const edge = { host: "10.0.0.5", port: 9443, tls: true, sni: "front.test" };
  assert.deepEqual(opens(), [
    { ...edge, protocol: "h2", name: "10.0.0.5:9443" },
    { ...edge, alpn: ["h2"], name: "10.0.0.5:9443#2" },
  ]);
});

test("Connect says what is wrong with the target, and opens nothing", async () => {
  const { store, opens } = setup();
  await store.populate();
  store.setTarget("lp1", "not a host");
  await assert.rejects(store.connect("lp1"), /Not a host:port/);
  store.setTarget("lp1", "");
  store.updateDraft("lp1", "GET / HTTP/1.1\r\n\r\n");
  await assert.rejects(store.connect("lp1"), /No Host to follow/);
  assert.deepEqual(opens(), []);
});

test("a refused Connect goes on to the caller, and can be tried again", async () => {
  const refused = { status: 502, body: { error: "upstream_error", message: "connection refused" } };
  const { store, on } = setup({ routes: { "POST /launch/connection": refused } });
  await store.populate();
  await assert.rejects(store.connect("lp1"), { code: "upstream_error" });
  assert.deepEqual(get(store).connecting, []);
  assert.equal(on("lp1"), null);
  await assert.rejects(store.connect("lp1"), { code: "upstream_error" });
});

test("a second Connect while one is opening does nothing, and a draft that goes elsewhere by then isn't put on it", async () => {
  let answer;
  const conn = { id: "slow", name: "a.test:80", host: "a.test", port: 80, tls: false, state: "open" };
  const { store, client, on, listed } = setup({ routes: { "POST /launch/connection": () => new Promise((resolve) => (answer = () => resolve(conn))) } });
  await store.populate();
  const first = store.connect("lp1");
  await store.connect("lp1");
  assert.equal(client.calls.filter((call) => call.method === "POST").length, 1);
  store.setTarget("lp1", "other.test:1");
  answer();
  await first;
  assert.equal(on("lp1"), null);
  assert.deepEqual(listed(), [["a.test:80", "open"]]);
});

test("any launchpad can use a connection, HTTPS shows its TLS, and leaving it brings the draft's own settings back", async () => {
  const { store, launched, on } = setup();
  await store.populate();
  store.setTarget("lp1", "https://edge.test:9443");
  await store.connect("lp1");
  await store.selectLaunchpad("lp2");
  assert.equal(httpsOf(get(store), "lp2"), false);
  store.useConnection("lp2", "c1");
  assert.equal(httpsOf(get(store), "lp2"), true);
  store.setUseHttps("lp2", false);
  assert.equal(httpsOf(get(store), "lp2"), true, "settled when it opened");
  await store.launch("lp2");
  store.useConnection("lp2", null);
  assert.equal(httpsOf(get(store), "lp2"), false);
  await store.launch("lp2");
  assert.deepEqual(launched(), [
    { raw: base64(textOf("b")), connection_id: "c1" },
    { raw: base64(textOf("b")), scheme: "http" },
  ]);
  assert.equal(on("lp1"), "c1");
  assert.equal(connectionOf(get(store), "lp1").State, "open");
});

test("with Advanced off, a launch is the plain one, on a connection or not", async () => {
  const { store, launched, on } = setup();
  await store.populate();
  await store.connect("lp1");
  store.setAdvanced(false);
  assert.equal(on("lp1"), null);
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: base64(textOf("a")), scheme: "http" }]);
});

test("connections are named by address, numbered while the name is taken", async () => {
  const cli = { id: "cli", name: "cli", host: "::1", port: 8080, tls: false, state: "open" };
  const { store, listed, opens } = setup({ conns: [cli, { ...cli, id: "cli2", name: "cli2" }, { ...cli, id: "cli3", name: "mine" }] });
  await store.populate();
  assert.deepEqual(listed().map(([name]) => name), ["[::1]:8080", "[::1]:8080#2", "mine"]);
  store.setTarget("lp1", "[::1]:8080");
  await store.connect("lp1");
  assert.equal(opens()[0].name, "[::1]:8080#3");
  store.onLaunchConnection(toConnection({ ...cli, id: "cli4", name: "mine" }));
  assert.equal(listed().at(-1)[0], "mine#2");
});

test("a connection another client opens and closes shows from the stream, with why it closed", async () => {
  const { store, listed } = setup();
  await store.populate();
  const conn = { id: "cli", name: "cli", host: "a.test", port: 80, tls: false, state: "open" };
  store.onLaunchConnection(toConnection(conn));
  assert.deepEqual(listed(), [["a.test:80", "open"]]);
  store.onLaunchConnection(toConnection({ ...conn, state: "closed", reason: "user" }));
  assert.deepEqual(listed(), [["a.test:80", "closed"]]);
  assert.equal(get(store).connections[0].Reason, "user");
  store.onLaunchConnection(toConnection(conn));
  assert.deepEqual(listed(), [["a.test:80", "closed"]], "a late event doesn't open it again");
});

test("a resync adds what opened and settles what closed, unseen", async () => {
  const { store, marasi, close, listed, problem } = setup();
  await store.populate();
  await store.connect("lp1");
  store.useConnection("lp2", null);
  await store.connect("lp1");
  store.setTarget("lp2", "z.test:1");
  await store.selectLaunchpad("lp2");
  store.setTarget("lp2", "z.test:1");
  await store.connect("lp2");
  close("c1", "origin_closed");
  marasi.conns = marasi.conns.filter((conn) => conn.id !== "c2");
  marasi.conns.push({ id: "new", name: "new", host: "n.test", port: 1, tls: true, state: "open" });
  await store.resync();
  assert.deepEqual(listed(), [["a.test:80", "closed"], ["z.test:1", "closed"], ["n.test:1", "open"]]);
  assert.equal(problem("lp1"), "Closed by the origin");
  assert.equal(problem("lp2"), "Closed", "Marasi no longer knows it");
});

test("a list read before a connection closed doesn't bring it back", async () => {
  let answer;
  const conn = { id: "cli", name: "cli", host: "a.test", port: 80, tls: false, state: "open" };
  const { store, listed } = setup({ routes: { "GET /launch/connection": () => new Promise((resolve) => (answer = () => resolve({ items: [conn] }))) } });
  const populated = store.populate();
  store.onLaunchConnection(toConnection({ ...conn, state: "closed", reason: "user" }));
  answer();
  await populated;
  assert.deepEqual(listed(), []);
});

test("a connection the origin closes stays, and its launchpads can't launch until they leave it", async () => {
  const { store, closed, listed, launched, opens, problem } = setup();
  await store.populate();
  await store.connect("lp1");
  await store.selectLaunchpad("lp2");
  store.useConnection("lp2", "c1");
  closed("c1", "origin_closed");
  assert.deepEqual(listed(), [["a.test:80", "closed"]]);
  for (const lp of ["lp1", "lp2"]) {
    assert.equal(problem(lp), "Closed by the origin");
    await assert.rejects(store.launch(lp), /Closed by the origin/);
  }
  store.useConnection("lp2", null);
  assert.equal(problem("lp2"), null);
  await store.launch("lp2");
  assert.equal(launched().length, 1);
  assert.equal(opens().length, 1, "nothing reconnects by itself");
  assert.equal(problem("lp1"), "Closed by the origin");
});

test("Reconnect opens the same again, in the same place, for every launchpad that was on it", async () => {
  const { store, marasi, closed, opens, listed, on, launched } = setup();
  await store.populate();
  marasi.chooses = "h2";
  store.setTarget("lp1", "https://10.0.0.5:9443");
  store.setSend("lp1", { sni: "front.test", alpn: "h2,http/1.1" });
  store.setView("lp1", "raw");
  await store.connect("lp1");
  await store.selectLaunchpad("lp2");
  store.setView("lp2", "raw");
  store.useConnection("lp2", "c1");
  store.onLaunchConnection(toConnection({ id: "cli", name: "other", host: "o.test", port: 1, tls: false, state: "open" }));
  await store.reconnect("c1");
  assert.equal(opens().length, 1, "it is still open");
  closed("c1", "cancelled");
  await store.reconnect("c1");
  assert.deepEqual(opens()[1], { host: "10.0.0.5", port: 9443, tls: true, sni: "front.test", alpn: ["h2", "http/1.1"], name: "10.0.0.5:9443" });
  assert.deepEqual([on("lp1"), on("lp2")], ["c2", "c2"]);
  assert.deepEqual(listed(), [["10.0.0.5:9443", "open"], ["other", "open"]]);
  await store.launch("lp2");
  assert.equal(launched()[0].connection_id, "c2");
});

test("Reconnect takes the new connection once, also when the stream brings it, or its close, first", async () => {
  let duringOpen = [];
  const { store, closed, listed, on } = setup({
    routes: {
      "POST /launch/connection": async (_, body) => {
        const conn = { id: body.host + duringOpen.length, state: "open", port: 80, ...body };
        for (const state of duringOpen) store.onLaunchConnection(toConnection({ ...conn, state }));
        return conn;
      },
    },
  });
  await store.populate();
  await store.connect("lp1");
  store.onLaunchConnection(toConnection({ id: "a.test0", name: "a.test:80", host: "a.test", port: 80, state: "closed", reason: "origin_closed" }));
  duringOpen = ["open"];
  await store.reconnect("a.test0");
  assert.deepEqual(listed(), [["a.test:80", "open"]]);
  assert.equal(on("lp1"), "a.test1");
  store.onLaunchConnection(toConnection({ id: "a.test1", host: "a.test", port: 80, state: "closed" }));
  duringOpen = ["open", "closed"];
  await store.reconnect("a.test1");
  assert.deepEqual(listed(), [["a.test:80", "closed"]]);
  assert.equal(on("lp1"), "a.test2");
});

// A setup whose lp1 is on c1, closed by the origin, and whose next Connect or
// Reconnect waits: `answer(conn)` lets Marasi answer it, and `refuse()` not.
async function opening() {
  let settle;
  let waits = false;
  const routes = {
    "POST /launch/connection": (_, body) => {
      const conn = { id: "c1", state: "open", ...body, port: body.port ?? 80 };
      if (!waits) return conn;
      return new Promise((resolve) => (settle = (answer) => resolve(answer ?? { ...conn, id: "c2" })));
    },
  };
  const all = setup({ routes });
  const { store } = all;
  await store.populate();
  await store.connect("lp1");
  const event = (id, state, fields = {}) =>
    store.onLaunchConnection(toConnection({ id, name: "a.test:80", host: "a.test", port: 80, tls: false, state, ...fields }));
  event("c1", "closed", { reason: "origin_closed" });
  waits = true;
  return { ...all, event, answer: () => settle(), refuse: () => settle({ status: 502, body: { error: "upstream_error" } }) };
}

test("a connection the origin closes at once is listed as closed, with why, whichever comes first", async () => {
  for (const states of [["closed"], ["closed", "open"], ["open", "closed"]]) {
    for (const again of [true, false]) {
      const { store, event, answer, listed, on, problem } = await opening();
      if (!again) store.removeConnection("c1");
      const opened = again ? store.reconnect("c1") : store.connect("lp1");
      for (const state of states) event("c2", state, state === "closed" ? { reason: "origin_closed" } : {});
      answer();
      await opened;
      assert.deepEqual(listed(), [["a.test:80", "closed"]], states.join());
      assert.equal(on("lp1"), "c2");
      assert.equal(problem("lp1"), "Closed by the origin");
    }
  }
});

test("Reconnect lists its connection once when a list has it before the answer", async () => {
  for (const closes of [false, true]) {
    const { store, event, answer, marasi, listed, on } = await opening();
    marasi.conns = [{ id: "c2", name: "a.test:80", host: "a.test", port: 80, tls: false, state: "open" }];
    const opened = store.reconnect("c1");
    await store.resync();
    if (closes) event("c2", "closed");
    answer();
    await opened;
    assert.deepEqual(listed(), [["a.test:80", closes ? "closed" : "open"]]);
    assert.equal(on("lp1"), "c2");
  }
});

test("Reconnect doesn't take another window's connection of the same name for its own", async () => {
  const { store, event, answer, listed, on } = await opening();
  const opened = store.reconnect("c1");
  event("theirs", "open");
  event("short", "open");
  event("short", "closed");
  assert.equal(on("lp1"), "c1");
  answer();
  await opened;
  assert.equal(on("lp1"), "c2");
  assert.deepEqual(get(store).connections.map(({ ID, Name }) => [ID, Name]), [["c2", "a.test:80"], ["theirs", "a.test:80#2"]]);
});

test("what another window opens during a Reconnect that fails is listed", async () => {
  const { store, event, refuse, on } = await opening();
  const opened = store.reconnect("c1");
  event("theirs", "open");
  refuse();
  await assert.rejects(opened, { code: "upstream_error" });
  assert.equal(on("lp1"), "c1");
  assert.deepEqual(get(store).connections.map(({ ID, State }) => [ID, State]), [["c1", "closed"], ["theirs", "open"]]);
});

test("a Connect, Reconnect or Disconnect the service or project left behind says nothing", async () => {
  const answers = [];
  const late = () => new Promise((resolve) => answers.push(() => resolve({ status: 502, body: { error: "upstream_error" } })));
  const conn = { host: "a.test", port: 80, tls: false };
  for (const leave of ["project", "service"]) {
    const { store, client, listed } = setup({
      conns: [{ ...conn, id: "open", name: "open", state: "open" }, { ...conn, id: "shut", name: "shut", state: "open" }],
      routes: { "POST /launch/connection": late, "POST /launch/connection/open/close": late },
    });
    // As the client's: calls bound to the service in use when bind() was asked.
    let service = 1;
    client.bind = () => {
      const asked = service;
      const post = async (...args) => {
        const [answer] = await Promise.allSettled([client.post(...args)]);
        if (asked !== service) throw superseded("POST");
        if (answer.status === "rejected") throw answer.reason;
        return answer.value;
      };
      return { get: client.get, post };
    };
    await store.populate();
    store.onLaunchConnection(toConnection({ ...conn, id: "shut", name: "shut", state: "closed" }));
    const all = [store.connect("lp1"), store.reconnect("shut"), store.disconnect("open")];
    await new Promise((resolve) => setImmediate(resolve));
    if (leave === "project") store.clear();
    else service++;
    const before = listed();
    for (const answer of answers.splice(0)) answer();
    await Promise.all(all);
    assert.deepEqual(listed(), before, leave);
    assert.deepEqual(get(store).connecting, []);
  }
});

test("Disconnect closes it for every launchpad, and Remove takes it out of the list", async () => {
  const { store, listed, on, problem, client } = setup();
  await store.populate();
  await store.connect("lp1");
  store.removeConnection("c1");
  assert.deepEqual(listed(), [["a.test:80", "open"]], "an open one stays");
  await store.disconnect("c1");
  assert.ok(client.calls.some((call) => call.path === "/launch/connection/c1/close"));
  assert.deepEqual(listed(), [["a.test:80", "closed"]]);
  assert.equal(problem("lp1"), "Disconnected");
  store.removeConnection("c1");
  assert.deepEqual(listed(), []);
  assert.equal(on("lp1"), null);
  assert.equal(problem("lp1"), null);
  store.onLaunchConnection(toConnection({ id: "c1", name: "a.test:80", host: "a.test", port: 80, state: "closed" }));
  assert.deepEqual(listed(), [], "its close, from the stream");
});

test("disconnecting one that closed first shows why it closed, and one Marasi forgot as closed", async () => {
  const conn = { id: "c1", name: "a.test:80", host: "a.test", port: 80, tls: false, state: "closed", reason: "origin_closed" };
  const answers = [{ status: 409, body: { error: "connection_closed", ...conn } }, { status: 404, body: { error: "not_found" } }];
  const { store, problem } = setup({ routes: { "POST /launch/connection/c1/close": () => answers[0], "POST /launch/connection/c2/close": () => answers[1] } });
  await store.populate();
  await store.connect("lp1");
  await store.disconnect("c1");
  assert.equal(problem("lp1"), "Closed by the origin");
  store.useConnection("lp1", null);
  await store.connect("lp1");
  await store.disconnect("c2");
  assert.equal(problem("lp1"), "Closed");
});

test("what a connection can't carry is a problem before the launch", async () => {
  const { store, marasi, problem, launched } = setup();
  await store.populate();
  store.setUseHttps("lp1", true);
  store.updateDraft("lp1", H2);
  await store.connect("lp1");
  assert.equal(problem("lp1"), null);
  store.setView("lp1", "raw");
  assert.equal(problem("lp1"), "HTTP/2 connection: no raw bytes");
  store.setView("lp1", "http");
  store.updateDraft("lp1", textOf("a"));
  assert.equal(problem("lp1"), "HTTP/2 connection: needs an HTTP/2 request");
  store.useConnection("lp1", null);
  await store.connect("lp1");
  store.updateDraft("lp1", H2);
  assert.equal(problem("lp1"), "Not an HTTP/2 connection");
  await assert.rejects(store.launch("lp1"), /Not an HTTP\/2 connection/);
  store.useConnection("lp1", null);
  store.setView("lp1", "raw");
  store.updateDraft("lp1", textOf("a"));
  store.setSend("lp1", { alpn: "h2,http/1.1" });
  marasi.chooses = "h2";
  await store.connect("lp1");
  assert.equal(problem("lp1"), null);
  store.setView("lp1", "http");
  assert.equal(problem("lp1"), "The origin chose h2: raw only");
  store.useConnection("lp1", null);
  store.setView("lp1", "raw");
  marasi.chooses = "http/1.1";
  await store.connect("lp1");
  store.setView("lp1", "http");
  assert.equal(problem("lp1"), null);
  assert.deepEqual(launched(), []);
});

test("a launch refused because its connection closed shows it closed", async () => {
  const refused = { status: 409, body: { error: "connection_closed" } };
  const { store, close, problem } = setup({ routes: { "POST /launchpad/lp1/launch": refused } });
  await store.populate();
  await store.connect("lp1");
  close("c1", "route_swapped");
  await assert.rejects(store.launch("lp1"), { code: "connection_closed" });
  assert.equal(problem("lp1"), "Closed: upstream proxy changed");
});

test("a busy refusal leaves the connection as it is", async () => {
  const { store, problem } = setup({ routes: { "POST /launchpad/lp1/launch": { status: 409, body: { error: "connection_busy" } } } });
  await store.populate();
  await store.connect("lp1");
  await assert.rejects(store.launch("lp1"), { code: "connection_busy" });
  assert.equal(problem("lp1"), null);
});

// ---- Picking an entry ----

const AT = { host: "a.test", port: 80, tls: false };
// Entries of lp1 sent over connections c1 and gone, and to the same address without one.
const SENT = {
  over: { lp: "lp1", metadata: { target: AT, connection_id: "c1" } },
  gone: { lp: "lp1", metadata: { raw: true, target: AT, connection_id: "gone" } },
  elsewhere: { lp: "lp1", metadata: { target: { ...AT, port: 81 } } },
  secure: { lp: "lp1", scheme: "https", metadata: { target: { ...AT, tls: true } } },
};
const C1 = { id: "c1", name: "one", ...AT, state: "open" };
const C2 = { id: "c2", name: "two", ...AT, state: "open" };

test("a picked entry uses its connection while that is open, and Launch goes on over it", async () => {
  const { store, on, launched } = setup({ entries: SENT, conns: [C1, C2] });
  await store.populate();
  store.useConnection("lp1", "c2");
  await store.selectEntry("lp1", "over");
  assert.equal(on("lp1"), "c1");
  assert.equal(offersSent(get(store), "lp1"), false);
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: base64(textOf("over")), connection_id: "c1" }]);
  store.useConnection("lp1", null);
  assert.equal(offersSent(get(store), "lp1"), true);
  store.useSent("lp1");
  assert.equal(on("lp1"), "c1");
});

test("otherwise the connection in use stays for the same address and TLS, and goes for another", async () => {
  const { store, on } = setup({ entries: SENT, conns: [C1, C2] });
  await store.populate();
  for (const [entry, kept] of Object.entries({ gone: "c2", a: "c2", elsewhere: null, secure: null })) {
    store.useConnection("lp1", "c2");
    await store.selectEntry("lp1", "over");
    store.useConnection("lp1", "c2");
    await store.selectEntry("lp1", entry);
    assert.equal(on("lp1"), kept, entry);
  }
  assert.equal(sendOf(get(store), "lp1").target, "a.test:80");
});

test("an entry whose connection closed brings none, and doesn't take a launchpad off its own closed one", async () => {
  const { store, on, closed } = setup({ entries: SENT, conns: [C1, C2] });
  await store.populate();
  closed("c1", "origin_closed");
  await store.selectEntry("lp1", "over");
  assert.equal(on("lp1"), null);
  await store.selectEntry("lp1", "elsewhere");
  store.useConnection("lp1", "c1");
  await store.selectEntry("lp1", "over");
  assert.equal(on("lp1"), "c1");
});

test("the entry that seeds the draft brings its connection, also when the list comes later", async () => {
  let answer;
  const { store, on } = setup({
    entries: { over: SENT.over },
    routes: { "GET /launch/connection": () => new Promise((resolve) => (answer = () => resolve({ items: [C1] }))) },
  });
  const populated = store.populate();
  while (!get(store).draftsByLaunchpad.lp1) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(on("lp1"), null);
  answer();
  await populated;
  assert.equal(on("lp1"), "c1");
});

test("a target changed before the list comes stays", async () => {
  let answer;
  const { store, on } = setup({
    entries: { over: SENT.over },
    routes: { "GET /launch/connection": () => new Promise((resolve) => (answer = () => resolve({ items: [C1] }))) },
  });
  const populated = store.populate();
  while (!get(store).draftsByLaunchpad.lp1) await new Promise((resolve) => setImmediate(resolve));
  store.setTarget("lp1", "mine.test:1");
  answer();
  await populated;
  assert.equal(on("lp1"), null);
});

test("a project switch clears the connections, and what closes with it stays away", async () => {
  const { store, marasi, close, listed, on } = setup();
  await store.populate();
  await store.connect("lp1");
  store.clear();
  assert.deepEqual(listed(), []);
  store.onLaunchConnection(toConnection(close("c1", "interrupted")));
  marasi.conns = [];
  await store.populate();
  assert.deepEqual(listed(), []);
  assert.equal(on("lp1"), null);
});

test("a deleted launchpad's kept draft follows Reconnect and Remove", async () => {
  const { store, closed, on } = setup({ routes: { "POST /launchpad": { id: "lp3" }, "GET /launchpad/lp3": { items: [] } } });
  await store.populate();
  await store.connect("lp1");
  store.updateDraft("lp1", textOf("mine"));
  await store.onLaunchpadDeleted({ ID: "lp1" });
  closed("c1", "origin_closed");
  await store.reconnect("c1");
  await store.restoreOrphanedDraft("lp1");
  assert.equal(on("lp3"), "c2");
});
