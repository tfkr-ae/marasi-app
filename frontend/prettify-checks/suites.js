// The conformance suites the prettify checks read. Each is pinned to a
// commit and fetched by it, so git itself proves the content, into the
// repo's .cache/ (gitignored). They are never committed. The benchmark
// fetches its npm packages here too (`packageFile`).
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SUITES = {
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
};

const cache = fileURLToPath(new URL("../../.cache/prettify-suites/", import.meta.url));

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
		const response = await fetch(tarball);
		if (!response.ok) throw new Error(`${tarball}: ${response.status}`);
		const bytes = Buffer.from(await response.arrayBuffer());
		const got = `sha512-${crypto.createHash("sha512").update(bytes).digest("base64")}`;
		if (got !== integrity) throw new Error(`${tarball}: wrong sha512`);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(archive, bytes);
	}
	return execFileSync("tar", ["-xOzf", archive, file], { maxBuffer: 64 << 20 });
}
