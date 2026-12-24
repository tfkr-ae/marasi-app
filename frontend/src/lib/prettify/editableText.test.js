import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, redo, undo } from "@codemirror/commands";
import { get } from "svelte/store";
import { CHECKED, createEditableText, createPrettifiedMemory, followText, PAUSE_MS } from "./editableText.js";
import { createPrettifier } from "./client.js";
import * as formatters from "./formatters.js";
import { wouldChange } from "./jobs.js";
import { threadWorker } from "./testWorker.js";
import { compactTemplate, prettifyTemplate } from "./template.js";
import { cycleEnding } from "./lineEndings.js";
import { templateBody } from "../armory/templateBody.js";
import { BLANK_REQUEST } from "../../stores/createLaunchpadStore.js";

const http = (type, body) => `POST /orders HTTP/1.1\r\nHost: shop.example\r\nContent-Type: ${type}\r\n\r\n${body}`;
const json = (body) => http("application/json", body);
const shows = (text) => text.replace(/\r\n?/g, "\n");
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

const ONE_LINE = '{"id":9007199254740993,"v":1.0,"id":2,"name":"Zoë \\u00e9"}';
const PRETTY = '{\n  "id": 9007199254740993,\n  "v": 1.0,\n  "id": 2,\n  "name": "Zoë \\u00e9"\n}';

// What the module uses of an editor's view.
class View {
  constructor(state) {
    this.state = state;
  }
  dispatch = (spec) => {
    const startState = this.state;
    const tr = spec.state ? spec : startState.update(spec);
    this.state = tr.state;
    const update = { startState, state: tr.state, docChanged: tr.docChanged, transactions: [tr] };
    for (const listener of tr.state.facet(EditorView.updateListener)) listener(update);
  };
}

// A pane over `sent`, the text the page would send. Scans run at once with
// the app's formatters, or wait in `scans` with `byHand`.
function setup(text, { byHand = false, memory = createPrettifiedMemory(), id = "draft", ...options } = {}) {
  const pane = { sent: text, scans: [], changes: 0, memory };
  const job = (change) => (given, { from, format, signal }) => {
    const answer = () => given.slice(0, from) + change(given.slice(from), format);
    if (!byHand) return Promise.resolve(answer());
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
      pane.scans.push({ signal, finish: () => resolve(answer()) });
    });
  };
  const { jobs = { prettify: formatters.prettifyToSend, compact: formatters.compact } } = options;
  const changes = (given, { from, format }) => jobs.prettify(given.slice(from), format) !== given.slice(from);
  const offer = { now: changes, later: async (given, asked) => changes(given, asked) };
  const edit = createEditableText({
    offer,
    onChange: (now) => {
      pane.sent = now;
      pane.changes++;
    },
    prettify: job(jobs.prettify),
    compact: job(jobs.compact),
    memory,
    ...options,
  });
  // As EditableText.svelte loads a text.
  pane.open = (given) => {
    pane.sent = given.text;
    edit.load(given);
    pane.view = new View(EditorState.create({ doc: given.text, extensions: [history(), edit.extension] }));
    edit.opened(pane.view);
  };
  pane.edit = edit;
  pane.state = () => get(edit);
  pane.shown = () => pane.view.state.doc.toString();
  pane.type = (find, insert) => {
    const from = pane.shown().indexOf(find);
    pane.view.dispatch({ changes: { from, to: from + find.length, insert }, userEvent: "input.type" });
  };
  pane.undo = () => undo(pane.view);
  pane.redo = () => redo(pane.view);
  pane.open({ id, text });
  return pane;
}

test("opening, loading another and closing never change a text", async () => {
  const pane = setup(json(ONE_LINE));
  pane.open({ id: "other", text: json("[1]") });
  await settled();
  pane.edit.destroy();
  assert.equal(pane.changes, 0);
  assert.deepEqual(pane.state(), { offered: true, prettified: false, pending: false, tooLarge: 0 });
});

test("Prettify is an edit: the text to send is the one on show", async () => {
  const pane = setup(json(ONE_LINE));
  await pane.edit.toggle();
  assert.equal(pane.sent, json(PRETTY));
  assert.equal(pane.shown(), shows(pane.sent));
  assert.equal(pane.changes, 1);
  assert.equal(pane.state().prettified, true);
});

test("off right after gives back the original text, line endings and spacing included", async () => {
  for (const text of [json('{"a": 1,\t"b":[ ]}\r\n'), json('{\r\n"a":1}'), http("application/xml", "<a>\r\n<b/><c/></a>"), http("text/css", "a{b:c}")]) {
    const pane = setup(text);
    await pane.edit.toggle();
    assert.notEqual(pane.sent, text);
    await pane.edit.toggle();
    assert.equal(pane.sent, text);
    assert.equal(pane.state().prettified, false);
  }
});

test("off after an edit puts JSON that was on one line back on one, edits kept", async () => {
  const pane = setup(json(ONE_LINE));
  await pane.edit.toggle();
  pane.type("1.0", "1.50");
  pane.type("shop.example", "test.example");
  assert.equal(pane.state().prettified, true);
  await pane.edit.toggle();
  assert.equal(pane.sent, json(ONE_LINE).replace("1.0", "1.50").replace("shop.example", "test.example"));
  assert.equal(pane.shown(), shows(pane.sent));
  assert.equal(pane.state().prettified, false);
});

test("an edit taken back by hand counts as none", async () => {
  const pane = setup(json('{"a": 1}'));
  await pane.edit.toggle();
  pane.type("1\n", "12\n");
  pane.type("12\n", "1\n");
  await pane.edit.toggle();
  assert.equal(pane.sent, json('{"a": 1}'));
});

test("off after an edit leaves everything else as it is", async () => {
  const cases = [
    [json('{"a":\n1}'), ": 1\n", ": 2\n"],
    [http("application/xml", "<a><b/><c/></a>"), "<b/>", "<d/>"],
    [json('{"a":1}'), "}", '}\n{\n  "b": 2\n}'],
  ];
  for (const [text, find, insert] of cases) {
    const pane = setup(text);
    await pane.edit.toggle();
    pane.type(find, insert);
    const { sent } = pane;
    await pane.edit.toggle();
    assert.equal(pane.sent, sent);
    assert.equal(pane.shown(), shows(sent));
    assert.equal(pane.state().prettified, false);
  }
});

test("undo brings the raw text back whole and redo the prettified one, and the button follows", async () => {
  const text = json(ONE_LINE);
  const pane = setup(text);
  await pane.edit.toggle();
  pane.undo();
  assert.equal(pane.sent, text);
  assert.equal(pane.state().prettified, false);
  pane.redo();
  assert.equal(pane.sent, json(PRETTY));
  assert.equal(pane.state().prettified, true);
  await pane.edit.toggle();
  pane.undo();
  assert.equal(pane.sent, json(PRETTY));
  assert.equal(pane.state().prettified, true);
});

test("Prettify is an undo step of its own between the edits before and after it", async () => {
  const pane = setup(json('{"a":1}'));
  pane.type("1}", "12}");
  await pane.edit.toggle();
  pane.type("12", "123");
  pane.undo();
  assert.equal(pane.sent, json('{\n  "a": 12\n}'));
  assert.equal(pane.state().prettified, true);
  pane.undo();
  assert.equal(pane.sent, json('{"a":12}'));
  assert.equal(pane.state().prettified, false);
  pane.undo();
  assert.equal(pane.sent, json('{"a":1}'));
});

test("undoing the off that only left the text as it was turns it on again", async () => {
  const pane = setup(json('{"a":\n1}'));
  await pane.edit.toggle();
  pane.type(": 1\n", ": 2\n");
  const { sent } = pane;
  await pane.edit.toggle();
  pane.undo();
  assert.equal(pane.sent, sent);
  assert.equal(pane.state().prettified, true);
});

test("typing during a scan drops its result, and nothing typed is lost", async () => {
  const pane = setup(json('{"a":1}'), { byHand: true });
  pane.edit.toggle();
  assert.equal(pane.state().pending, true);
  pane.type("1}", "15}");
  assert.equal(pane.scans[0].signal.aborted, true);
  pane.scans[0].finish();
  await settled();
  assert.equal(pane.sent, json('{"a":15}'));
  assert.deepEqual(pane.state(), { offered: true, prettified: false, pending: false, tooLarge: 0 });
});

test("typing while an edited text is being compacted drops that too", async () => {
  const pane = setup(json('{"a":1}'), { byHand: true });
  pane.edit.toggle();
  pane.scans[0].finish();
  await settled();
  pane.type(": 1\n", ": 2\n");
  pane.edit.toggle();
  pane.type(": 2\n", ": 3\n");
  pane.scans[1].finish();
  await settled();
  assert.equal(pane.sent, json('{\n  "a": 3\n}'));
  assert.equal(pane.state().prettified, true);
});

test("until a scan is done the raw text is what is sent, and a late result never lands in the next text", async () => {
  const pane = setup(json('{"a":1}'), { byHand: true });
  pane.edit.toggle();
  await settled();
  assert.equal(pane.sent, json('{"a":1}'));
  pane.open({ id: "next", text: json('{"b":2}') });
  pane.scans[0].finish();
  await settled();
  assert.equal(pane.sent, json('{"b":2}'));
  assert.equal(pane.changes, 0);
  assert.equal(pane.memory.get("next", pane.sent), null);
});

test("closing, cancelling and a second press end a scan", async () => {
  for (const end of ["destroy", "cancel", "toggle"]) {
    const pane = setup(json('{"a":1}'), { byHand: true });
    pane.edit.toggle();
    pane.edit[end]();
    pane.scans[0].finish();
    await settled();
    assert.equal(pane.sent, json('{"a":1}'), end);
    assert.equal(pane.scans.length, 1, end);
  }
});

test("form and NDJSON bodies, unknown formats, no body, read-only texts and lost bytes aren't offered Prettify", async () => {
  const texts = [
    http("application/x-www-form-urlencoded", "a=1&b=2"),
    http("application/x-ndjson", '{"a":1}\n{"b":2}'),
    http("text/event-stream", 'data: {"a":1}\n\n'),
    http("text/plain", "a b"),
    "GET / HTTP/1.1\r\nHost: shop.example\r\n\r\n",
    json(`{"a":"${"x".repeat(300)}\uFFFD"}`),
    "",
  ];
  for (const text of texts) {
    const pane = setup(text);
    assert.equal(pane.state().offered, false, text);
    await pane.edit.set(true);
    assert.equal(pane.sent, text);
    assert.equal(pane.changes, 0);
  }
  const pane = setup(json("[1]"));
  pane.open({ id: "held", text: json("[1]"), readonly: true });
  assert.equal(pane.state().offered, false);
  await pane.edit.toggle();
  assert.equal(pane.changes, 0);
});

test("NDJSON sent as JSON stays as it is", async () => {
  const pane = setup(json('{"a":1}\n{"b":2}\n'));
  await pane.edit.toggle();
  assert.equal(pane.changes, 0);
  assert.equal(pane.state().prettified, false);
});

test("the offer follows the text, and stays while there is something to turn off", async () => {
  const pane = setup(json('{"a":1}'));
  pane.type("application/json", "application/x-www-form-urlencoded");
  assert.equal(pane.state().offered, true, "the body still reads as JSON");
  pane.type('{"a":1}', "a=1");
  assert.equal(pane.state().offered, false);
  pane.undo();
  await pane.edit.toggle();
  pane.type("{", "a");
  assert.equal(pane.state().offered, true);
});

test("a bare message goes by the format it is given", async () => {
  const pane = setup('{"a":1}', { bodyOf: () => ({ from: 0, format: "json" }) });
  await pane.edit.toggle();
  assert.equal(pane.sent, '{\n  "a": 1\n}');
  const plain = setup('{"a":1}', { bodyOf: () => ({ from: 0, format: null }) });
  assert.equal(plain.state().offered, false);
});

test("an Armory template keeps its markers whole, on, off and compacted after an edit", async () => {
  const template = { bodyOf: (text) => templateBody(text), jobs: { prettify: prettifyTemplate, compact: compactTemplate } };
  const text = json('{ "id":"n-@@1@@","o":@@{"a": [1]}@@.raw(),"t":"\\@{{`{{`}} x","k":{ @@k  k@@:{{uuid}}}}');
  const pretty = json('{\n  "id": "n-@@1@@",\n  "o": @@{"a": [1]}@@.raw(),\n  "t": "\\@{{`{{`}} x",\n  "k": {\n    @@k  k@@: {{uuid}}\n  }\n}');
  const pane = setup(text, template);
  await pane.edit.toggle();
  assert.equal(pane.sent, pretty);
  await pane.edit.toggle();
  assert.equal(pane.sent, text);
  await pane.edit.toggle();
  pane.type("n-", "nn-");
  await pane.edit.toggle();
  assert.equal(shows(pane.sent), shows(json('{"id":"nn-@@1@@","o":@@{"a": [1]}@@.raw(),"t":"\\@{{`{{`}} x","k":{ @@k  k@@:{{uuid}}}}')));
  const framed = setup(json("[@@1@@]"), { ...template, bodyOf: (given) => templateBody(given, "connect") });
  assert.equal(framed.state().offered, false);
});

test("a body over the limit stays raw until asked, and a press takes the offer away", async () => {
  const text = json('{"a":1}');
  const pane = setup(text, { limit: 5 });
  await pane.edit.toggle();
  assert.equal(pane.state().tooLarge, 7);
  assert.equal(pane.sent, text);
  await pane.edit.toggle();
  assert.equal(pane.state().tooLarge, 0);
  await pane.edit.toggle();
  await pane.edit.prettifyAnyway();
  assert.equal(pane.sent, json('{\n  "a": 1\n}'));
  assert.equal(pane.state().tooLarge, 0);
  await pane.edit.toggle();
  assert.equal(pane.sent, text);
});

test("a text left prettified can still be turned off when it is opened again", async () => {
  const text = json('{"a": 1}');
  const first = setup(text);
  await first.edit.toggle();
  first.edit.destroy();
  const again = setup(first.sent, { memory: first.memory });
  assert.equal(again.state().prettified, true);
  await again.edit.toggle();
  assert.equal(again.sent, text);
  const raw = setup(again.sent, { memory: first.memory });
  assert.equal(raw.state().prettified, false);
});

test("a text that was reverted, replaced or belongs to another opens raw", async () => {
  const text = json('{"a": 1}');
  const pane = setup(text);
  await pane.edit.toggle();
  const { sent } = pane;
  for (const given of [{ id: "draft", text }, { id: "draft", text: json("[1]") }, { id: "other", text: sent }]) {
    pane.open(given);
    assert.equal(pane.state().prettified, false);
    assert.equal(pane.sent, given.text);
  }
});

test("the memory forgets the oldest texts past its room, never the newest", () => {
  const memory = createPrettifiedMemory({ maxTexts: 2, maxSize: 100 });
  const origin = { raw: { text: "[1]" } };
  for (const id of ["a", "b", "c"]) memory.set(id, id, origin);
  assert.equal(memory.get("a", "a"), null);
  assert.equal(memory.get("c", "c"), origin);
  memory.set("big", "x".repeat(200), origin);
  assert.equal(memory.get("c", "c"), null);
  assert.equal(memory.get("big", "x".repeat(200)), origin);
});

test("the cursor stays on the character it was at", async () => {
  const pane = setup(json('{"a":1,"b":[2,3]}'));
  const beside = () => pane.shown().slice(pane.view.state.selection.main.head).trimStart().slice(0, 3);
  const at = pane.shown().indexOf('"b"');
  pane.view.dispatch({ selection: { anchor: at } });
  await pane.edit.toggle();
  assert.equal(pane.view.state.selection.main.head, pane.shown().indexOf('"b"'));
  await pane.edit.toggle();
  assert.equal(pane.view.state.selection.main.head, at);
  assert.equal(beside(), '"b"');
});

test("a position in the head, on whitespace or past the end is followed too", () => {
  const doc = (text) => EditorState.create({ doc: text }).doc;
  const raw = doc("H\n\n[1,2]");
  const pretty = doc("H\n\n[\n  1,\n  2\n]");
  assert.equal(followText(raw, pretty, 3, 2), 2);
  assert.equal(followText(raw, pretty, 3, 3), 3);
  assert.equal(followText(raw, pretty, 3, raw.length), pretty.length);
  assert.equal(followText(pretty, raw, 3, 5), raw.toString().indexOf("1"));
  assert.equal(followText(pretty, raw, 3, pretty.length), raw.length);
});

test("a formatter that fails leaves the text, and the next press tries again", async () => {
  const error = console.error;
  console.error = () => {};
  try {
    const pane = setup(json("[1]"), { prettify: () => Promise.reject(new Error("broken")) });
    await pane.edit.toggle();
    assert.equal(pane.sent, json("[1]"));
    assert.deepEqual(pane.state(), { offered: true, prettified: false, pending: false, tooLarge: 0 });
  } finally {
    console.error = error;
  }
});

// A pane whose scans run in the real worker.
function realPane(t, text) {
  const workers = [];
  const run = createPrettifier(() => {
    workers.push(threadWorker());
    return workers.at(-1);
  });
  t.after(() => workers.forEach((worker) => worker.terminate()));
  const as = (job) => (given, options) => run(given, { ...options, job });
  return setup(text, { prettify: as("prettifyToSend"), compact: as("compact") });
}
const sized = (body, ...more) => ["POST /orders HTTP/2", "host: shop.example", "content-type: application/json", ...more, "", body].join("\r\n");

test("a right Content-Length follows Prettify in the same undo step, and the cursor stays with its line", async (t) => {
  const text = sized('{"n":"é"}', "content-length: 10", "a: b");
  const pane = realPane(t, text);
  pane.view.dispatch({ selection: { anchor: pane.shown().indexOf("a: b") } });
  await pane.edit.toggle();
  const pretty = sized('{\n  "n": "é"\n}', "content-length: 15", "a: b");
  assert.equal(pane.sent, pretty);
  assert.equal(pane.shown(), shows(pretty));
  assert.equal(pane.view.state.selection.main.head, pane.shown().indexOf("a: b"));
  pane.undo();
  assert.equal(pane.sent, text);
  pane.redo();
  assert.equal(pane.sent, pretty);
  await pane.edit.toggle();
  assert.equal(pane.sent, text);
});

test("Content-Length follows Prettify, typing after it, and Prettify going off", async (t) => {
  const pane = realPane(t, sized('{"n":1}', "content-length: 7"));
  await pane.edit.toggle();
  assert.equal(pane.sent, sized('{\n  "n": 1\n}', "content-length: 12"));
  pane.type("1\n}", "12\n}");
  assert.equal(pane.sent, sized('{\n  "n": 12\n}', "content-length: 13"));
  await pane.edit.toggle();
  assert.equal(pane.sent, sized('{"n":12}', "content-length: 8"));
});

test("a wrong Content-Length stays through typing and Prettify", async (t) => {
  const pane = realPane(t, sized('{"n":1}', "content-length: 3"));
  pane.type("1}", "12}");
  await pane.edit.toggle();
  pane.type("12\n}", "123\n}");
  await pane.edit.toggle();
  assert.equal(pane.sent, sized('{"n":123}', "content-length: 3"));
});

test("a Content-Length that is still right when Prettify goes off after an edit follows the compacted body", async (t) => {
  const pane = realPane(t, sized('{"n":1}', "content-length: 7"));
  await pane.edit.toggle();
  pane.type("1\n}", "2\n}");
  await pane.edit.toggle();
  assert.equal(pane.sent, sized('{"n":2}', "content-length: 7"));
});

test("typing, Prettify and typing again keep a head's mixed endings", async (t) => {
  const pane = realPane(t, 'POST / HTTP/1.1\r\nHost: x\nA: 1\rB: 2\r\nContent-Type: application/json\r\n\n{"n":1}');
  pane.type("Host: x", "Host: xy");
  await pane.edit.toggle();
  pane.type("A: 1", "A: 11");
  assert.equal(pane.sent, 'POST / HTTP/1.1\r\nHost: xy\nA: 11\rB: 2\r\nContent-Type: application/json\r\n\n{\n  "n": 1\n}');
});

test("a body whose breaks are all CRLF is laid out with CRLF", async (t) => {
  const pane = realPane(t, sized('{\r\n"n":[1]}\r\n', "content-length: 13"));
  await pane.edit.toggle();
  assert.equal(pane.sent, sized('{\r\n  "n": [\r\n    1\r\n  ]\r\n}', "content-length: 26"));
});

test("a request typed from a new launchpad's text has CRLF line endings", () => {
  const pane = setup(BLANK_REQUEST);
  pane.type("GET /", "POST /orders");
  pane.type("Host: ", "Host: shop.example\nContent-Type: application/json");
  const end = pane.view.state.doc.length;
  pane.view.dispatch({ changes: { from: end, insert: '{"a":1}' }, userEvent: "input.type" });
  assert.equal(pane.sent, 'POST /orders HTTP/1.1\r\nHost: shop.example\r\nContent-Type: application/json\r\n\r\n{"a":1}');
});

test("a request typed in an empty text has a head with CRLFs; a bare message has none of its own", () => {
  const typed = "GET / HTTP/1.1\nHost: x\n\na\nb";
  const typeIn = (options) => {
    const pane = setup("", options);
    for (const [i, char] of [...typed].entries()) pane.view.dispatch({ changes: { from: i, insert: char }, userEvent: "input.type" });
    return pane.sent;
  };
  assert.equal(typeIn(), "GET / HTTP/1.1\r\nHost: x\r\n\r\na\nb");
  assert.equal(typeIn({ bodyOf: () => ({ from: 0, format: null }), isMessage: () => false }), typed);
});

// A timer run by hand, and long checks answered by hand.
function setupLong(text, options = {}) {
  const timers = new Set();
  const timer = {
    set: (run, ms) => {
      const entry = { run, ms };
      timers.add(entry);
      return entry;
    },
    clear: (entry) => timers.delete(entry),
  };
  const checks = [];
  const later = (given, { signal, from, format }) =>
    new Promise((resolve, reject) => {
      const answer = formatters.prettifyToSend(given.slice(from), format) !== given.slice(from);
      signal.addEventListener("abort", () => reject(signal.reason));
      checks.push({ text: given, signal, answer: () => resolve(answer), late: resolve, fail: reject });
    });
  const pane = setup(text, { timer, offer: { now: () => assert.fail("a long body was read on the UI thread"), later }, ...options });
  pane.checks = checks;
  pane.waits = () => [...timers].map(({ ms }) => ms);
  // Lets `ms` go by, and answers the check that starts.
  pane.pass = (ms) => {
    for (const entry of [...timers]) if (entry.ms <= ms) timers.delete(entry), entry.run();
  };
  pane.answered = async () => {
    checks.at(-1).answer();
    await settled();
  };
  return pane;
}
const record = (i) => `{"id":${i},"name":"user ${i}"}`;
const RECORDS = Array.from({ length: 8000 }, (_, i) => record(i));
const LONG = `[${RECORDS.join(",")}]`;
const LONG_LINES = RECORDS.join("\n");

test("a 200 KB JSON body is offered Prettify once the check says yes, and one of many values never", async () => {
  assert.ok(LONG.length > 200_000 && LONG_LINES.length > 200_000);
  for (const [body, offered] of [[LONG, true], [LONG_LINES, false]]) {
    const pane = setupLong(json(body));
    const seen = [];
    pane.edit.subscribe((state) => seen.push(state.offered));
    assert.equal(pane.state().offered, false);
    pane.pass(0);
    assert.equal(pane.state().offered, false);
    await pane.edit.toggle();
    assert.equal(pane.changes, 0, "the shortcut follows the button");
    await pane.answered();
    assert.equal(pane.state().offered, offered);
    if (!offered) assert.ok(!seen.includes(true));
    await pane.edit.toggle();
    assert.equal(pane.state().prettified, offered);
  }
});

test("typing keeps the last answer until it pauses: a comment hides the button, and taking it out brings it back", async () => {
  const pane = setupLong(json(LONG));
  pane.pass(0);
  await pane.answered();
  pane.type('"id":7,', '"id":7,/');
  pane.type('"id":7,/', '"id":7,/**/');
  assert.deepEqual(pane.waits(), [PAUSE_MS]);
  assert.equal(pane.checks.length, 1);
  assert.equal(pane.state().offered, true);
  pane.pass(PAUSE_MS);
  await pane.answered();
  assert.equal(pane.state().offered, false);
  pane.type("/**/", "");
  assert.equal(pane.state().offered, false);
  pane.pass(PAUSE_MS);
  await pane.answered();
  assert.equal(pane.state().offered, true);
});

test("a late answer is dropped: after an edit, another text, and closing", async () => {
  const leave = [
    (pane) => pane.type('"id":7,', '"id":77,'),
    (pane) => pane.open({ id: "other", text: json(LONG_LINES) }),
    (pane) => pane.edit.destroy(),
  ];
  for (const go of leave) {
    const pane = setupLong(json(LONG));
    pane.pass(0);
    const [check] = pane.checks;
    go(pane);
    assert.equal(check.signal.aborted, true);
    check.late(true);
    await settled();
    assert.equal(pane.state().offered, false);
  }
  // One that was already on its way when the text changed.
  const pane = setupLong(json(LONG));
  pane.pass(0);
  pane.checks[0].late(true);
  pane.open({ id: "other", text: json(LONG_LINES) });
  await settled();
  assert.equal(pane.state().offered, false);
});

test("a check that fails offers nothing", async (t) => {
  t.mock.method(console, "error", () => {});
  const pane = setupLong(json(LONG));
  pane.pass(0);
  pane.checks[0].fail(new Error("the worker failed"));
  await settled();
  assert.equal(pane.state().offered, false);
});

test("a long prettified text keeps its button without a check, and its raw text has it back at once", async () => {
  const pane = setupLong(json(LONG));
  pane.pass(0);
  await pane.answered();
  await pane.edit.toggle();
  pane.type('"id": 7,', '"id": 7, /* x */');
  pane.pass(PAUSE_MS);
  assert.equal(pane.state().offered, true);
  assert.equal(pane.checks.length, 1);
  pane.undo();
  await pane.edit.toggle();
  assert.deepEqual([pane.sent, pane.state().offered, pane.state().prettified], [json(LONG), true, false]);
  assert.equal(pane.checks.length, 1);
  assert.deepEqual(pane.waits(), []);
});

test("pressing it while the last answer is out of date changes nothing that should stay, and hides it", async () => {
  const pane = setupLong(json(LONG));
  pane.pass(0);
  await pane.answered();
  pane.type('"id":7,', '"id":7,/**/');
  const { sent } = pane;
  await pane.edit.toggle();
  assert.equal(pane.sent, sent);
  assert.equal(pane.state().offered, false);
});

test("a body over the limit is offered Prettify anyway only when it would change", async () => {
  for (const [body, tooLarge] of [[LONG, LONG.length], [LONG_LINES, 0]]) {
    const pane = setupLong(json(body), { limit: 100_000 });
    pane.pass(0);
    await pane.answered();
    await pane.edit.toggle();
    assert.equal(pane.state().tooLarge, tooLarge);
    assert.equal(pane.changes, 0);
    await pane.edit.prettifyAnyway();
    assert.equal(pane.state().prettified, Boolean(tooLarge));
  }
});

test("Prettify isn't offered for a text it would leave as it is, for any reason", () => {
  const xml = (body) => http("text/xml", body);
  for (const [text, offered] of [
    [json('{"a":1}'), true], [json('{"a":1}\n{"b":2}'), false], [json('null\n{"a":1}'), false], [json('{"a":1, // x\n"b":2}'), false], [json('{"a":it\'s}'), false],
    [http("text/javascript", "var a=1;"), true], [http("text/javascript", "for(;;);[1]"), false], [xml("<a><b/></a>"), true], [xml("5\n<a><b/></a>"), false],
    // Laid out already.
    [json('{\n  "a": 1\n}'), false],
  ]) assert.equal(setup(text).state().offered, offered, text);

  const template = { bodyOf: (text) => templateBody(text), jobs: { prettify: prettifyTemplate, compact: compactTemplate } };
  for (const body of ['{"a":{{if .X}}1{{else}}2{{end}}}', '[{{- range $i := .X -}}1,{{end}}2]', "{{ with .X }}[1]{{end}}", '{"a":1,//@@b@@\n"c":2}']) assert.equal(setup(json(body), template).state().offered, false, body);
  for (const body of ['{"a":"{{uuid}}"}', '{"a":"if {{.Payload 0 "if"}} end"}', '{"a":"@@{{if}}@@"}', '{"a":"{{iffy}}"}']) assert.equal(setup(json(body), template).state().offered, true, body);
  for (const length of ["12", "@@12@@", "{{len}}", "@@x@@"]) assert.equal(setup(xml(`${length}\n<a><b/></a>`), template).state().offered, false, length);
});

test("the worker's answer is the same as the one given at once", async (t) => {
  const workers = [];
  const run = createPrettifier(() => (workers.push(threadWorker()), workers.at(-1)));
  t.after(() => workers.forEach((worker) => worker.terminate()));
  for (const [body, answer] of [['{"a":1}', true], ["1\n2", false], ["{{if .X}}[1]{{end}}", false]]) {
    assert.equal(await run(body, { from: 0, format: "json", job: "prettifyTemplate", ask: true }), answer, body);
    assert.equal(wouldChange("prettifyTemplate", body, "json"), answer, body);
  }
  assert.equal(await run("a=1", { format: null, ask: true }), false);
});

test("a changed line ending is an edit: reported once, and undone once", () => {
  const text = json("{}");
  const pane = setup(text);
  pane.view.dispatch(cycleEnding(pane.view.state, 1));
  assert.equal(pane.sent, text.replace("\r\n", "\n"));
  assert.equal(pane.changes, 1);
  pane.undo();
  assert.equal(pane.sent, text);
  assert.equal(pane.changes, 2);
  pane.redo();
  assert.equal(pane.sent, text.replace("\r\n", "\n"));
});

test("turning Prettify off keeps a line ending changed since", async () => {
  const pane = setup(json(ONE_LINE));
  await pane.edit.toggle();
  pane.view.dispatch(cycleEnding(pane.view.state, 1));
  await pane.edit.toggle();
  assert.ok(pane.sent.startsWith("POST /orders HTTP/1.1\nHost"), JSON.stringify(pane.sent.slice(0, 40)));
  assert.equal(pane.state().prettified, false);
});

test("a line ending changed on a text Prettify can change keeps it offered", async () => {
  const pane = setup(json(ONE_LINE));
  pane.view.dispatch(cycleEnding(pane.view.state, 1));
  assert.equal(pane.state().offered, true);
  await pane.edit.toggle();
  assert.equal(pane.sent, json(PRETTY).replace("\r\n", "\n"));
});

test("a text put in from another view is an edit: undo takes it back, line endings too", () => {
  const before = json(ONE_LINE);
  const pane = setup(before);
  for (const after of [
    before.replace("orders", "ordérs"),
    before.replace("Host: shop.example\r\n", "Host: shop.example\n"),
    "\r\r\n\n",
    "",
  ]) {
    pane.edit.replaceText(after);
    assert.equal(pane.sent, after);
    pane.undo();
    assert.equal(pane.sent, before);
    pane.redo();
    assert.equal(pane.sent, after);
    pane.undo();
  }
});

test("putting the same text in changes nothing", () => {
  const pane = setup(json(ONE_LINE));
  pane.edit.replaceText(json(ONE_LINE));
  assert.equal(pane.changes, 0);
});

test("a text put in only replaces what differs, so the cursor stays with its text", () => {
  const pane = setup("GET /abc HTTP/1.1\r\nHost: a.test\r\n\r\n");
  const at = pane.shown().indexOf("a.test");
  pane.view.dispatch({ selection: { anchor: at } });
  pane.edit.replaceText("GET /abcdef HTTP/1.1\r\nHost: a.test\r\n\r\n");
  assert.equal(pane.view.state.selection.main.head, at + 3);
});

test("an undo and redo made in another view are undo steps of their own", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const text = (body) => `GET / HTTP/1.1\r\nHost: a.test\r\n\r\n${body}`;
  const pane = setup(text("abc"));
  pane.edit.replaceText(text("abc!"));
  t.mock.timers.tick(1000); // Past what the history joins.
  pane.edit.replaceText(text("abc"), { alone: true });
  pane.edit.replaceText(text("abc!"), { alone: true });
  pane.undo();
  assert.equal(pane.sent, text("abc"));
});
