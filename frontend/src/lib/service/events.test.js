// Every event the service publishes (events.js) has a `.on(name, …)`
// subscription somewhere in the app's stores or lib, so another client's
// change never waits for a resync. The scan reads the source: a name counts
// when a file calls `.on("name"`, or when it lists the name in an array and
// subscribes through a variable (`for (const name of [...]) service.on(name, …)`,
// `names.map((name) => client.on(name, …))`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SERVICE_EVENTS } from "./events.js";

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function sourceFiles(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== "bindings") files.push(...sourceFiles(path));
    } else if (/\.(js|svelte)$/.test(name) && !/\.test\.js$/.test(name)) {
      files.push(path);
    }
  }
  return files;
}

// Drops comments, so a name in one never counts. A `//` after a colon is a
// URL in a string, not a comment.
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const EVENT_NAME = String.raw`[a-z][a-z_-]*(?:\.[a-z_-]+)+`;
// A name given straight to on() may have no dot, such as stream_message.
const ON_NAME = String.raw`[a-z][a-z_-]*(?:\.[a-z_-]+)*`;

// Already-stripped variant used internally by appSubscriptions to avoid
// re-stripping comments and compiling O(files * exports) regexes.
const IDENT_RE = /[A-Za-z_$][\w$]*/g;
const ON_CALL_RE = new RegExp(String.raw`\.on\(\s*["'\`](${ON_NAME})["'\`]`, "g");
const ARRAY_RE = /\[[^[\]]*\]/g;
const ARRAY_EVENT_RE = new RegExp(String.raw`["'](${EVENT_NAME})["']`, "g");
const LISTED_EVENT_RE = new RegExp(String.raw`["'](${EVENT_NAME})["']\s*[:,\]]`, "g");

function subscribedNamesFromCode(code) {
  const names = new Set();
  for (const [, name] of code.matchAll(ON_CALL_RE)) names.add(name);
  if (/\.on\(\s*[A-Za-z_$]/.test(code)) {
    for (const [array] of code.matchAll(ARRAY_RE)) {
      for (const [, name] of array.matchAll(ARRAY_EVENT_RE)) names.add(name);
    }
  }
  return names;
}

/** The event names a source text subscribes to. */
function subscribedNames(text) {
  return subscribedNamesFromCode(withoutComments(text));
}

// A file that subscribes with a variable name (`.on(name` or a bare
// `on(name`) can take its names from a list or handler map another file
// exports, such as `Object.entries(logbookEvents(store))`. Those names count
// when the subscribing file uses the export.
const subscribesByVariable = (code) => /\bon\(\s*[A-Za-z_$]/.test(code);

function listedNamesFromCode(code) {
  const names = new Set();
  for (const [, name] of code.matchAll(LISTED_EVENT_RE)) names.add(name);
  return names;
}

/** The quoted event names in a source's arrays and object keys. */
function listedNames(text) {
  return listedNamesFromCode(withoutComments(text));
}

function appSubscriptions() {
  const files = ["stores", "lib", "routes"].flatMap((dir) => sourceFiles(join(src, dir)));
  const code = new Map(files.map((file) => [file, withoutComments(readFileSync(file, "utf8"))]));
  const exporters = new Map();
  for (const [file, text] of code) {
    for (const [, name] of text.matchAll(/export\s+(?:const|function|let)\s+([A-Za-z_$][\w$]*)/g)) exporters.set(name, file);
  }
  const listedByFile = new Map();
  const listedFor = (file) => {
    let cached = listedByFile.get(file);
    if (!cached) {
      cached = listedNamesFromCode(code.get(file));
      listedByFile.set(file, cached);
    }
    return cached;
  };
  const names = new Set();
  for (const [file, text] of code) {
    for (const name of subscribedNamesFromCode(text)) names.add(name);
    if (!subscribesByVariable(text)) continue;
    for (const name of listedFor(file)) names.add(name);
    const seenSources = new Set([file]);
    for (const ident of text.match(IDENT_RE) ?? []) {
      const from = exporters.get(ident);
      if (!from || seenSources.has(from)) continue;
      seenSources.add(from);
      for (const name of listedFor(from)) names.add(name);
    }
  }
  return names;
}

test("the scan counts direct subscriptions and names a variable subscribes to", () => {
  const text = `
    service.on("traffic.request", onRequest);
    // service.on("commented.out", nothing);
    for (const name of ["waypoint.added", "waypoint.removed"]) service.on(name, changed);
    const url = "http://example.com/a.b";`;
  assert.deepEqual([...subscribedNames(text)].sort(), ["traffic.request", "waypoint.added", "waypoint.removed"]);
  assert.deepEqual([...subscribedNames(`const names = ["a.b"]; service.on("c.d", f);`)], ["c.d"]);
});

test("a handler map's keys and a list's items are listed names", () => {
  const map = `export const handlers = () => ({ "finding.created": f, "chrome.path.added": g });
    export const NAMES = ["update.available", "update.failed"];
    // "commented.out": nothing
    const url = "http://example.com/a.b";`;
  assert.deepEqual([...listedNames(map)].sort(), ["chrome.path.added", "finding.created", "update.available", "update.failed"]);
});

test("every event the service publishes has a subscription in the app", () => {
  const subscribed = appSubscriptions();
  const missing = SERVICE_EVENTS.filter((name) => !subscribed.has(name));
  assert.deepEqual(missing, [], `no service.on(…) for: ${missing.join(", ")}`);
});
