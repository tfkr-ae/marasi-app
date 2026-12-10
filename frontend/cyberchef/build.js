// Builds CyberChef from its pinned release tag into frontend/static/tools/cyberchef,
// which the app serves from its own origin (docs/adr/2026-11-21-cyberchef-
// runs-as-its-own-ui-served-same-origin.md). The built files are never
// committed. The build:
// - pins ua-parser-js to 1.x (MIT): CyberChef's "Parse User Agent" asks for
//   2.x, which is AGPL-3.0, and the build stops if any 2.x is installed;
// - drops the precompressed .gz and .br copies and the bundle report;
// - ships GCHQ's LICENSE beside the files, whose headers it keeps;
// - puts an in-memory localStorage first in index.html's <head>
//   (memoryStorage.js), so nothing CyberChef stores reaches the app's origin,
//   and says so in MARASI-NOTICE.txt;
// - runs webpack at low CPU priority (nice -n 15; not on Windows).
//
//   node frontend/cyberchef/build.js
//
// The output's stamp (.marasi-build.json) records every input: the tag, the
// source checksum, the ua-parser-js pin, memoryStorage.js and BUILD_REVISION.
// build.js does nothing when this checkout's output already matches it.
//
// Every git worktree of the repo shares one build per stamp: it lives in the
// main checkout's .cache/cyberchef/<stamp hash>/ (found through
// git rev-parse --git-common-dir; .cache is gitignored). A worktree whose
// output doesn't match copies that build in; only when it's missing does
// build.js build, then saves its output there. Entries are written to a
// temporary directory and renamed in, and one lock in the work directory
// keeps two worktrees from building in it at once. Changing any input
// changes the stamp, and with it the key, so an old build is never reused.
// Without git (say, a tarball checkout) there is no shared cache and
// everything stays in this checkout, as before.
//
// CYBERCHEF_WORK_DIR moves the download and its node_modules (default
// .cache/cyberchef-<tag> in the main checkout, or in this one without git),
// so a rebuild reuses them. prepareSource() is the download and install
// alone: the licence check (frontend/tool-checks/licences.js) reads the
// installed tree from it.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withMemoryStorage } from "./memoryStorage.js";

export const CYBERCHEF_TAG = "v11.6.0";
const SOURCE_URL = `https://github.com/gchq/CyberChef/archive/refs/tags/${CYBERCHEF_TAG}.tar.gz`;
const SOURCE_SHA256 = "2cba92752364e7d82fcdc1ad00f7c0b1501953ed9a689180de11748f279132c1";
export const UA_PARSER_VERSION = "1.0.41";
// Bump when the build's steps change, so existing output is rebuilt.
const BUILD_REVISION = 2;

const DROPPED = [/\.gz$/, /\.br$/, /\.zip$/, /^BundleAnalyzerReport\.html$/];

/** Whether a file of CyberChef's build output (path relative to it) ships with the app. */
export function shipsFile(relative) {
  const name = relative.split(/[\\/]/).join("/");
  return !DROPPED.some((pattern) => pattern.test(name));
}

/** Whether an installed ua-parser-js package.json may be built in: 1.x under MIT only. */
export function allowedUaParser(pkg) {
  return /^1\./.test(pkg?.version ?? "") && pkg?.license === "MIT";
}

/**
 * tar's arguments to unpack source.tar.gz into extract/, run from the work
 * directory. The names are relative because GNU tar (Git Bash on Windows)
 * reads "D:\…" as host "D" and fails with "Cannot connect to D".
 */
export function tarExtractArgs() {
  return ["-xzf", "source.tar.gz", "-C", "extract"];
}

/** SHA-256 of a text file with LF line endings, so Windows CRLF checkouts match Linux stamps. */
export function hashTextFile(filePath) {
  return createHash("sha256").update(fs.readFileSync(filePath, "utf8").replaceAll("\r\n", "\n")).digest("hex");
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const outDir = path.join(repoRoot, "frontend/static/tools/cyberchef");
const STAMP_FILE = ".marasi-build.json";
const stamp = {
  tag: CYBERCHEF_TAG,
  sha256: SOURCE_SHA256,
  uaParser: UA_PARSER_VERSION,
  memoryStorage: hashTextFile(path.join(here, "memoryStorage.js")),
  revision: BUILD_REVISION,
};

function log(message) {
  console.log(`cyberchef: ${message}`);
}

/** Whether `dir` holds a build stamped exactly `expected`. */
export function matchesStamp(dir, expected) {
  try {
    return JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, STAMP_FILE), "utf8"))) === JSON.stringify(expected);
  } catch {
    return false;
  }
}

/** The shared cache's key for a stamp: any change to it gives a new key. */
export function cacheKey(expected) {
  return createHash("sha256").update(JSON.stringify(expected)).digest("hex").slice(0, 16);
}

/**
 * The main checkout of the git repository holding `dir`, which every worktree
 * shares: the parent of `git rev-parse --git-common-dir`. Null without git,
 * or when the common directory isn't a checkout's .git (a bare repository or
 * a submodule), so nothing is ever put outside the repo.
 */
export function mainCheckout(dir) {
  const result = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: dir, encoding: "utf8" });
  if (result.status !== 0 || !result.stdout.trim()) return null;
  const common = path.resolve(dir, result.stdout.trim());
  return path.basename(common) === ".git" ? path.dirname(common) : null;
}

// Copies `from` to `to` through a sibling temporary directory and a rename,
// so `to` is never seen half-written. Resolves to false when another process
// put `to` in place first (its copy is as good).
function copyAtomically(from, to, filter) {
  const staging = `${to}.tmp-${process.pid}-${Date.now()}`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.cpSync(from, staging, { recursive: true, filter });
    try {
      fs.renameSync(staging, to);
      return true;
    } catch (err) {
      if (["EEXIST", "ENOTEMPTY", "EPERM"].includes(err.code) && fs.existsSync(to)) return false;
      throw err;
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/**
 * Makes `outDir` hold the build stamped `expected`, the cheapest way it can:
 * it's already there ("current"), the shared cache at `cacheDir` has it
 * ("cached"), or `build()` makes it ("built"), which is then saved to the
 * cache. A null `cacheDir` means no shared cache. `lock` wraps the build;
 * the cache is checked again inside it, since whoever held it may just have
 * saved this build.
 */
export async function ensureBuilt({ outDir, expected, cacheDir, build, lock = (fn) => fn(), say = log }) {
  if (matchesStamp(outDir, expected)) return "current";
  const entry = cacheDir && path.join(cacheDir, cacheKey(expected));
  const restore = () => {
    if (!entry || !matchesStamp(entry, expected)) return false;
    fs.rmSync(outDir, { recursive: true, force: true });
    copyAtomically(entry, outDir);
    say(`copied ${expected.tag} from the shared build in ${entry}`);
    return true;
  };
  if (restore()) return "cached";
  return lock(async () => {
    if (restore()) return "cached";
    await build();
    if (entry && copyAtomically(outDir, entry)) say(`saved the build to ${entry}`);
    return "built";
  });
}

// Holds `dir`/.lock while fn runs, waiting while another live process holds
// it. A lock whose process is gone (killed mid-build) is taken over.
async function withLock(dir, fn) {
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, ".lock");
  for (let waiting = false; ; ) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
    if (!lockHeld(lock)) {
      fs.rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (!waiting) log(`waiting for another build in ${dir}`);
    waiting = true;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
  try {
    return await fn();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

function lockHeld(lock) {
  let pid;
  try {
    pid = Number(fs.readFileSync(path.join(lock, "pid"), "utf8"));
  } catch {
    // Just made, its pid not written yet; or left behind long ago.
    try {
      return Date.now() - fs.statSync(lock).mtimeMs < 30_000;
    } catch {
      return false;
    }
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

/** The command that runs `command args` at low CPU priority: nice -n 15, except on Windows. */
export function lowPriority(command, args, platform = process.platform) {
  return platform === "win32" ? [command, args] : ["nice", ["-n", "15", command, ...args]];
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status ?? result.signal})`);
}

async function fetchSource(workDir) {
  const srcDir = path.join(workDir, "src");
  if (fs.existsSync(path.join(srcDir, "package.json"))) return srcDir;
  log(`downloading ${SOURCE_URL}`);
  const response = await fetch(SOURCE_URL);
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(body).digest("hex");
  if (digest !== SOURCE_SHA256) throw new Error(`source checksum ${digest}, expected ${SOURCE_SHA256}`);
  const archive = path.join(workDir, "source.tar.gz");
  fs.writeFileSync(archive, body);
  const extractDir = path.join(workDir, "extract");
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir);
  run("tar", tarExtractArgs(), workDir);
  const [top] = fs.readdirSync(extractDir);
  fs.rmSync(srcDir, { recursive: true, force: true });
  fs.renameSync(path.join(extractDir, top), srcDir);
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.rmSync(archive);
  return srcDir;
}

// Every ua-parser-js the install holds, nested copies included.
function installedUaParsers(dir, found = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith("@")) installedUaParsers(full, found);
    else {
      if (entry.name === "ua-parser-js") found.push(JSON.parse(fs.readFileSync(path.join(full, "package.json"), "utf8")));
      installedUaParsers(path.join(full, "node_modules"), found);
    }
  }
  return found;
}

function install(srcDir) {
  const pkgFile = path.join(srcDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
  if (pkg.dependencies["ua-parser-js"] !== UA_PARSER_VERSION || !fs.existsSync(path.join(srcDir, "node_modules"))) {
    pkg.dependencies["ua-parser-js"] = UA_PARSER_VERSION;
    fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
    log(`installing dependencies (ua-parser-js ${UA_PARSER_VERSION})`);
    run("npm", ["install", "--no-audit", "--no-fund"], srcDir);
  }
  const parsers = installedUaParsers(path.join(srcDir, "node_modules"));
  const refused = parsers.filter((parser) => !allowedUaParser(parser));
  if (!parsers.length || refused.length) {
    throw new Error(`ua-parser-js must be 1.x (MIT); found ${parsers.map((p) => `${p.version} (${p.license})`).join(", ") || "none"}`);
  }
}

function build(srcDir) {
  log("building (webpack at low priority, a few minutes)");
  // The prod task without its lint, download zip and hash steps.
  run(...lowPriority("npx", ["grunt", "clean:prod", "clean:config", "exec:generateConfig", "findModules", "webpack:web"]), srcDir);
}

function publish(srcDir) {
  const prod = path.join(srcDir, "build/prod");
  const staging = `${outDir}.tmp`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(outDir), { recursive: true });
  fs.cpSync(prod, staging, {
    recursive: true,
    filter: (from) => from === prod || shipsFile(path.relative(prod, from)),
  });
  const index = path.join(staging, "index.html");
  fs.writeFileSync(index, withMemoryStorage(fs.readFileSync(index, "utf8")));
  fs.copyFileSync(path.join(srcDir, "LICENSE"), path.join(staging, "LICENSE"));
  fs.writeFileSync(
    path.join(staging, "MARASI-NOTICE.txt"),
    `CyberChef ${CYBERCHEF_TAG}, Crown Copyright, Apache-2.0 (see LICENSE).\n` +
      `Built by the Marasi app from GCHQ's release tag, with two changes by Marasi:\n` +
      `- ua-parser-js is pinned to ${UA_PARSER_VERSION} (MIT) for the "Parse User Agent" operation;\n` +
      `- index.html starts with a script (data-marasi="memory-storage") that gives the page an\n` +
      `  in-memory localStorage, so CyberChef's options stay out of the app's storage.\n` +
      `GCHQ does not endorse Marasi.\n`,
  );
  fs.writeFileSync(path.join(staging, STAMP_FILE), `${JSON.stringify(stamp)}\n`);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.renameSync(staging, outDir);
}

function workDir(shared) {
  return path.resolve(process.env.CYBERCHEF_WORK_DIR || path.join(shared ?? repoRoot, ".cache", `cyberchef-${CYBERCHEF_TAG}`));
}

async function prepare(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const srcDir = await fetchSource(dir);
  install(srcDir);
  return srcDir;
}

/** Downloads and installs CyberChef's pinned source (no build); resolves to its directory. */
export async function prepareSource() {
  const dir = workDir(mainCheckout(repoRoot));
  return withLock(dir, () => prepare(dir));
}

async function main() {
  // The main checkout, shared by every worktree, or null without git.
  const shared = mainCheckout(repoRoot);
  const dir = workDir(shared);
  const outcome = await ensureBuilt({
    outDir,
    expected: stamp,
    cacheDir: shared && path.join(shared, ".cache", "cyberchef"),
    lock: (fn) => withLock(dir, fn),
    build: async () => {
      const srcDir = await prepare(dir);
      build(srcDir);
      publish(srcDir);
      log(`built ${CYBERCHEF_TAG} into ${path.relative(repoRoot, outDir)}`);
    },
  });
  if (outcome === "current") log(`${CYBERCHEF_TAG} is up to date`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`cyberchef: ${err.message}`);
    process.exit(1);
  });
}
