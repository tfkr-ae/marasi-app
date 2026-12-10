import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { allowedUaParser, cacheKey, ensureBuilt, hashTextFile, lowPriority, mainCheckout, matchesStamp, shipsFile, tarExtractArgs } from "./build.js";

test("the app ships CyberChef's files and licences, but not its precompressed copies or the bundle report", () => {
  for (const file of ["index.html", "assets/main.js", "modules/UserAgent.js", "ChefWorker.js.LICENSE.txt", "LICENSE", "assets/fonts/Roboto.woff2"]) {
    assert.equal(shipsFile(file), true, file);
  }
  for (const file of ["index.html.gz", "assets/main.js.br", "modules/Crypto.js.gz", "BundleAnalyzerReport.html", "CyberChef_v11.6.0.zip"]) {
    assert.equal(shipsFile(file), false, file);
  }
});

test("only ua-parser-js 1.x (MIT) may be built in, never the AGPL 2.x", () => {
  assert.equal(allowedUaParser({ version: "1.0.41", license: "MIT" }), true);
  assert.equal(allowedUaParser({ version: "2.0.10", license: "AGPL-3.0-or-later" }), false);
  assert.equal(allowedUaParser({ version: "2.0.0", license: "MIT" }), false);
  assert.equal(allowedUaParser({ version: "1.0.41", license: "AGPL-3.0" }), false);
});

test("tar unpacks the source by relative names, so a Windows drive letter never reaches it", () => {
  const args = tarExtractArgs();
  for (const arg of args) assert.doesNotMatch(arg, /^[A-Za-z]:|^[\\/]/, arg);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "cyberchef-tar-"));
  try {
    fs.mkdirSync(path.join(work, "pack", "CyberChef-11.6.0"), { recursive: true });
    fs.writeFileSync(path.join(work, "pack", "CyberChef-11.6.0", "package.json"), "{}");
    const packed = spawnSync("tar", ["-czf", "../source.tar.gz", "CyberChef-11.6.0"], { cwd: path.join(work, "pack") });
    assert.equal(packed.status, 0, String(packed.stderr));
    fs.mkdirSync(path.join(work, "extract"));
    const unpacked = spawnSync("tar", args, { cwd: work });
    assert.equal(unpacked.status, 0, String(unpacked.stderr));
    assert.ok(fs.existsSync(path.join(work, "extract", "CyberChef-11.6.0", "package.json")));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

const STAMP = { tag: "v11.6.0", sha256: "abc", uaParser: "1.0.41", memoryStorage: "def", revision: 3 };

// A scratch directory, removed after the test.
function scratch(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cyberchef-cache-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A stand-in for build() + publish(): writes a stamped output and counts runs.
function fakeBuild(outDir, stamp) {
  const calls = { count: 0 };
  calls.build = async () => {
    calls.count++;
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "index.html"), `<html>${calls.count}</html>`);
    fs.writeFileSync(path.join(outDir, ".marasi-build.json"), `${JSON.stringify(stamp)}\n`);
  };
  return calls;
}

test("a worktree copies a build another worktree saved, without building", async (t) => {
  const dir = scratch(t);
  const cacheDir = path.join(dir, "main/.cache/cyberchef");
  const first = path.join(dir, "one/frontend/static/tools/cyberchef");
  const second = path.join(dir, "two/frontend/static/tools/cyberchef");
  const say = () => {};

  const builder = fakeBuild(first, STAMP);
  assert.equal(await ensureBuilt({ outDir: first, expected: STAMP, cacheDir, build: builder.build, say }), "built");
  assert.equal(builder.count, 1);
  assert.ok(matchesStamp(path.join(cacheDir, cacheKey(STAMP)), STAMP));
  assert.deepEqual(fs.readdirSync(cacheDir), [cacheKey(STAMP)], "no temporary entry is left behind");

  const other = fakeBuild(second, STAMP);
  assert.equal(await ensureBuilt({ outDir: second, expected: STAMP, cacheDir, build: other.build, say }), "cached");
  assert.equal(other.count, 0);
  assert.equal(fs.readFileSync(path.join(second, "index.html"), "utf8"), "<html>1</html>");
  assert.ok(matchesStamp(second, STAMP));

  assert.equal(await ensureBuilt({ outDir: second, expected: STAMP, cacheDir, build: other.build, say }), "current");
  assert.equal(other.count, 0);
});

test("a build is checked for in the cache again once the lock is held", async (t) => {
  const dir = scratch(t);
  const cacheDir = path.join(dir, "cache");
  const outDir = path.join(dir, "out");
  const builder = fakeBuild(outDir, STAMP);
  // Whoever held the lock saved this build meanwhile.
  const lock = async (fn) => {
    fs.mkdirSync(path.join(cacheDir, cacheKey(STAMP)), { recursive: true });
    fs.writeFileSync(path.join(cacheDir, cacheKey(STAMP), ".marasi-build.json"), JSON.stringify(STAMP));
    return fn();
  };
  assert.equal(await ensureBuilt({ outDir, expected: STAMP, cacheDir, build: builder.build, lock, say: () => {} }), "cached");
  assert.equal(builder.count, 0);
});

test("a changed stamp misses the cache and builds again under a new key", async (t) => {
  const dir = scratch(t);
  const cacheDir = path.join(dir, "cache");
  const outDir = path.join(dir, "out");
  const say = () => {};
  await ensureBuilt({ outDir, expected: STAMP, cacheDir, build: fakeBuild(outDir, STAMP).build, say });

  for (const change of [{ tag: "v11.7.0" }, { sha256: "abd" }, { uaParser: "1.0.42" }, { memoryStorage: "deg" }, { revision: 4 }]) {
    const next = { ...STAMP, ...change };
    assert.notEqual(cacheKey(next), cacheKey(STAMP), JSON.stringify(change));
    const builder = fakeBuild(outDir, next);
    assert.equal(await ensureBuilt({ outDir, expected: next, cacheDir, build: builder.build, say }), "built", JSON.stringify(change));
    assert.equal(builder.count, 1);
  }
  assert.ok(matchesStamp(path.join(cacheDir, cacheKey(STAMP)), STAMP), "the old entry is left alone");
});

test("an entry whose stamp doesn't match its key is never copied", async (t) => {
  const dir = scratch(t);
  const cacheDir = path.join(dir, "cache");
  const outDir = path.join(dir, "out");
  const entry = path.join(cacheDir, cacheKey(STAMP));
  fs.mkdirSync(entry, { recursive: true });
  fs.writeFileSync(path.join(entry, ".marasi-build.json"), JSON.stringify({ ...STAMP, revision: 1 }));
  const builder = fakeBuild(outDir, STAMP);
  assert.equal(await ensureBuilt({ outDir, expected: STAMP, cacheDir, build: builder.build, say: () => {} }), "built");
  assert.equal(builder.count, 1);
});

test("without git there is no shared cache, and the build stays in the checkout", async (t) => {
  const dir = scratch(t);
  const saved = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = path.dirname(dir);
  t.after(() => {
    if (saved === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
    else process.env.GIT_CEILING_DIRECTORIES = saved;
  });
  const checkout = path.join(dir, "tarball");
  fs.mkdirSync(checkout);
  const cacheDir = mainCheckout(checkout);
  assert.equal(cacheDir, null);

  const outDir = path.join(checkout, "frontend/static/tools/cyberchef");
  const builder = fakeBuild(outDir, STAMP);
  assert.equal(await ensureBuilt({ outDir, expected: STAMP, cacheDir, build: builder.build, say: () => {} }), "built");
  assert.equal(builder.count, 1);
  assert.deepEqual(fs.readdirSync(dir), ["tarball"]);
  assert.equal(await ensureBuilt({ outDir, expected: STAMP, cacheDir, build: builder.build, say: () => {} }), "current");
});

test("every worktree finds the same main checkout", (t) => {
  const dir = scratch(t);
  const main = path.join(dir, "main");
  const git = (cwd, ...args) => {
    const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  fs.mkdirSync(main);
  git(main, "init", "-q");
  git(main, "commit", "-q", "--allow-empty", "-m", "init");
  git(main, "worktree", "add", "-q", path.join(dir, "tree"));
  fs.mkdirSync(path.join(dir, "tree", "frontend"));
  assert.equal(mainCheckout(main), main);
  assert.equal(mainCheckout(path.join(dir, "tree", "frontend")), main);
});

test("webpack runs at low CPU priority, except on Windows", () => {
  assert.deepEqual(lowPriority("npx", ["grunt"], "darwin"), ["nice", ["-n", "15", "npx", "grunt"]]);
  assert.deepEqual(lowPriority("npx", ["grunt"], "linux"), ["nice", ["-n", "15", "npx", "grunt"]]);
  assert.deepEqual(lowPriority("npx", ["grunt"], "win32"), ["npx", ["grunt"]]);
});

test("hashing a text file ignores CRLF vs LF line endings, so Windows matches a Linux stamp", (t) => {
  const dir = scratch(t);
  const lf = path.join(dir, "lf.js");
  const crlf = path.join(dir, "crlf.js");
  const changed = path.join(dir, "changed.js");
  fs.writeFileSync(lf, "line 1\nline 2\n");
  fs.writeFileSync(crlf, "line 1\r\nline 2\r\n");
  fs.writeFileSync(changed, "line 1\nline 3\n");
  assert.equal(hashTextFile(crlf), hashTextFile(lf));
  assert.notEqual(hashTextFile(changed), hashTextFile(lf));
});
