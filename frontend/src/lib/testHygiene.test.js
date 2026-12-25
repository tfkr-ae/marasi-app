import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Guard against the patterns that cause flaky or slow frontend tests:
// - Wall-clock timing checks (`performance.now()`, `Date.now() - ...`): use
//   `cpuMs` from `frontend/src/lib/testTime.js` (or wrap in `timed()`).
// - Real sleeps of 100 ms or more outside `timed()`: use mock time with `timed`.
// - Bare `ensureSyntaxTree(...)` calls that discard the tree instead of
//   updating EditorState: use `parsed()` from `httpHighlight/testParse.js`.

const SRC = fileURLToPath(new URL("..", import.meta.url));
const SELF = "lib/testHygiene.test.js";
const SKIP = new Set(["bindings"]);

const LONG_SLEEP_MS = 100;
const LONG_SLEEP = /setTimeout\s*\([^,\n]+,\s*(\d[\d_]*)\s*\)/g;
const PERF_NOW = /\bperformance\.now\s*\(/;
const DATE_ELAPSED = /\bDate\.now\s*\(\s*\)\s*-/;
const BARE_ENSURE_TREE = /^\s*ensureSyntaxTree\s*\(/;

// Allowlisted lines (`{ file, text, reason }`); stale entries fail the test.
const ALLOWED = [];

function testFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : testFiles(path);
    return entry.name.endsWith(".test.js") ? [path] : [];
  });
}

const isComment = (line) => /^\s*(?:\*|\/\/|\/\*)/.test(line);

// Track whether the current line sits inside a top-level `timed(` block.
function insideTimedFlags(lines) {
  const flags = new Array(lines.length).fill(false);
  let inTimed = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^timed\s*\(/.test(line)) inTimed = true;
    else if (/^(?:test|it|describe)\s*\(/.test(line)) inTimed = false;
    flags[i] = inTimed;
    if (inTimed && /^\}\);\s*$/.test(line)) inTimed = false;
  }
  return flags;
}

function scan() {
  const offenders = [];
  const used = new Set();
  const allowed = (file, line) => {
    const entry = ALLOWED.find((e) => e.file === file && line.includes(e.text));
    if (entry) used.add(entry);
    return Boolean(entry);
  };

  for (const path of testFiles(SRC)) {
    const file = relative(SRC, path);
    if (file === SELF) continue;
    const lines = readFileSync(path, "utf8").split("\n");
    const inTimed = insideTimedFlags(lines);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isComment(line)) continue;
      const n = i + 1;

      if (PERF_NOW.test(line) && !allowed(file, line)) {
        offenders.push(`${file}:${n}: wall-clock performance.now() — use cpuMs from testTime.js`);
      }
      if (BARE_ENSURE_TREE.test(line) && !allowed(file, line)) {
        offenders.push(`${file}:${n}: ensureSyntaxTree() without using its result — use parsed() from httpHighlight/testParse.js`);
      }
      if (!inTimed[i] && DATE_ELAPSED.test(line) && !allowed(file, line)) {
        offenders.push(`${file}:${n}: wall-clock Date.now() elapsed check — use cpuMs or timed() from testTime.js`);
      }
      if (!inTimed[i]) {
        for (const match of line.matchAll(LONG_SLEEP)) {
          const ms = Number(match[1].replaceAll("_", ""));
          if (ms >= LONG_SLEEP_MS && !allowed(file, line)) {
            offenders.push(`${file}:${n}: real ${ms} ms setTimeout sleep — use timed() from testTime.js`);
          }
        }
      }
    }
  }

  const stale = ALLOWED.filter((e) => !used.has(e)).map((e) => `${e.file}: ${e.text}`);
  return { offenders, stale };
}

let cachedScan;
function scanOnce() {
  return (cachedScan ??= scan());
}

test("frontend tests avoid wall-clock timing asserts, real >=100ms sleeps, and discarded ensureSyntaxTree calls", () => {
  assert.deepEqual(scanOnce().offenders, [], scanOnce().offenders.join("\n"));
});

test("every test-hygiene allowlist entry still matches a line", () => {
  assert.deepEqual(scanOnce().stale, [], "Remove stale entries from ALLOWED in testHygiene.test.js");
});
