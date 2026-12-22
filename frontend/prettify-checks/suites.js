// The conformance suites the prettify checks read. Each is pinned to a
// commit and fetched by it, so git itself proves the content, or by its
// sha512, into the repo's .cache/ (gitignored). They are never committed. The benchmark
// fetches its npm packages here too (`packageFile`).
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SUITES = {
	// The W3C's own release, not in git: an archive pinned by its sha512.
	xml: {
		name: "W3C-XML",
		release: "20130923",
		archive: "https://www.w3.org/XML/Test/xmlts20130923.tar.gz",
		integrity: "sha512-1cTSazJO0h9OBkHNf4t22/negN+LUZmC5E1ByWDfKf0DYY4C6Wk7LRGtBtGcSpZSdMlaBI7DuWU+rLkZp/i3Mw==",
	},
	json: {
		name: "JSONTestSuite",
		repo: "https://github.com/nst/JSONTestSuite",
		commit: "1ef36fa01286573e846ac449e8683f8833c5b26a",
	},
	js: {
		name: "test262",
		repo: "https://github.com/tc39/test262",
		commit: "3bdf15a6e251c469fea90cc613486b84272785a7",
	},
	css: {
		name: "css-parsing-tests",
		repo: "https://github.com/SimonSapin/css-parsing-tests",
		commit: "203ce36bffd617db7f118c551e32794561fb273d",
	},
	// The last commit with the tree construction tests, which moved to web-platform-tests.
	html: {
		name: "html5lib-tests",
		repo: "https://github.com/html5lib/html5lib-tests",
		commit: "9329e64694e7835d0dcff9811e22856ef6ad16f9",
	},
	// Real pages, some of them minified, saved as they were served.
	pages: {
		name: "readability",
		repo: "https://github.com/mozilla/readability",
		commit: "ab4027a8b37669745016869a37a504727992b2ba",
	},
};

const cache = fileURLToPath(new URL("../../.cache/prettify-suites/", import.meta.url));

/** What is at `url`, checked against its sha512. */
async function download(url, integrity) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${url}: ${response.status}`);
	const bytes = Buffer.from(await response.arrayBuffer());
	const got = `sha512-${crypto.createHash("sha512").update(bytes).digest("base64")}`;
	if (got !== integrity) throw new Error(`${url}: wrong sha512`);
	return bytes;
}

/** The directory that holds the suite of an `archive`, downloaded if it isn't there. */
export async function downloadSuite({ name, release, archive, integrity }) {
	const digest = crypto.createHash("sha256").update(integrity).digest("hex").slice(0, 12);
	const dir = path.join(cache, `${name}-${release}-${digest}`);
	if (fs.existsSync(dir)) return dir;
	const bytes = await download(archive, integrity);
	const partial = `${dir}.tmp`;
	fs.rmSync(partial, { recursive: true, force: true });
	fs.mkdirSync(partial, { recursive: true });
	execFileSync("tar", ["-xzf", "-", "-C", partial], { input: bytes });
	fs.renameSync(partial, dir);
	return dir;
}

/** The directory that holds `suite`, fetched if it isn't there. */
export function fetchSuite({ name, repo, commit }) {
	const dir = path.join(cache, `${name}-${commit.slice(0, 12)}`);
	if (fs.existsSync(dir)) return dir;
	// Moved into place whole, so a stopped fetch is never taken for the suite.
	const partial = `${dir}.tmp`;
	fs.rmSync(partial, { recursive: true, force: true });
	fs.mkdirSync(partial, { recursive: true });
	const git = (...args) => execFileSync("git", ["-c", "core.autocrlf=false", "-C", partial, ...args], { stdio: ["ignore", "ignore", "inherit"] });
	git("init", "--quiet");
	git("fetch", "--quiet", "--depth", "1", repo, commit);
	git("checkout", "--quiet", "FETCH_HEAD");
	fs.renameSync(partial, dir);
	return dir;
}

/**
 * A file's bytes from an npm package pinned by the registry's sha512
 * (`{ tarball, integrity, file }`), downloaded into `dir` if it isn't there.
 */
export async function packageFile({ tarball, integrity, file }, dir = path.join(cache, "packages")) {
	// The digest is in the name, so a changed pin is downloaded again.
	const digest = crypto.createHash("sha256").update(integrity).digest("hex").slice(0, 12);
	const archive = path.join(dir, `${path.basename(tarball, ".tgz")}-${digest}.tgz`);
	if (!fs.existsSync(archive)) {
		const bytes = await download(tarball, integrity);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(archive, bytes);
	}
	return execFileSync("tar", ["-xOzf", archive, file], { maxBuffer: 64 << 20 });
}
