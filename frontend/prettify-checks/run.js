// Runs the conformance suites against the app's formatters
// (scripts/check-prettify.sh). Any difference fails the run.
import { FORMATTERS } from "../src/lib/prettify/formatters.js";
import { checkJson } from "./json.js";
import { SUITES, fetchSuite } from "./suites.js";

let failed = false;

function report(name, { files, unread, unchanged, failures }) {
	failed ||= !files || failures.length > 0;
	console.log(`${files && !failures.length ? "PASS" : "FAIL"} ${name}: ${files} files, ${failures.length} differences, ${unread} the reference parser can't read, ${unchanged} runs changed nothing`);
	for (const { file, encoding, difference } of failures) console.log(`  ${file} (${encoding}): ${difference}`);
}

const jsonSuite = fetchSuite(SUITES.json);
for (const format of ["json", "ndjson"]) report(`${SUITES.json.name} as ${format}`, checkJson(jsonSuite, FORMATTERS[format]));

process.exit(failed ? 1 : 0);
