// The conformance suites the prettify checks read. Each is pinned to a
// commit and fetched by it, so git itself proves the content, into the
// repo's .cache/ (gitignored). They are never committed.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SUITES = {
	json: {
		name: "JSONTestSuite",
		repo: "https://github.com/nst/JSONTestSuite",
		commit: "1ef36fa01286573e846ac449e8683f8833c5b26a",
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
