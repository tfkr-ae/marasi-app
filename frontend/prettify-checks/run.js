// Runs the conformance suites and real files against the app's formatters
// (scripts/check-prettify.sh). Any difference fails the run.
import { FORMATTERS } from "../src/lib/prettify/formatters.js";
import { CSS_BUNDLES, JS_BUNDLES } from "./bundles.js";
import { checkCssSuite, checkStyleSheet } from "./css.js";
import { checkBundle, checkTest262 } from "./js.js";
import { checkJson } from "./json.js";
import { SUITES, fetchSuite, packageFile } from "./suites.js";

let failed = false;

function list(failures) {
	for (const { file, encoding, difference } of failures.slice(0, 100)) console.log(`  ${file ? `${file} ` : ""}(${encoding}): ${difference}`);
	if (failures.length > 100) console.log(`  and ${failures.length - 100} more`);
}

function report(name, { files, unread, unchanged, failures }) {
	failed ||= !files || failures.length > 0;
	console.log(`${files && !failures.length ? "PASS" : "FAIL"} ${name}: ${files} files, ${failures.length} differences, ${unread} the reference parser can't read, ${unchanged} runs changed nothing`);
	list(failures);
}

/** One of the real files, checked whole and cut short. */
function reportBundle(label, cuts, { lines, failures }) {
	failed ||= failures.length > 0;
	console.log(`${failures.length ? "FAIL" : "PASS"} ${label}: ${lines} lines, ${failures.length} differences, whole and cut at ${cuts} places`);
	list(failures);
}

const jsonSuite = fetchSuite(SUITES.json);
for (const format of ["json", "ndjson"]) report(`${SUITES.json.name} as ${format}`, checkJson(jsonSuite, FORMATTERS[format]));

const test262 = checkTest262(fetchSuite(SUITES.js), FORMATTERS.js);
report(SUITES.js.name, test262);
console.log(`  ${test262.read} readings compared and ${test262.cuts} cuts checked. Read under each goal its metadata names, so a file can count twice. Not read:`);
for (const [reason, count] of [...test262.reasons].sort((a, b) => b[1] - a[1])) console.log(`  ${count} ${reason}`);
for (const bundle of JS_BUNDLES) reportBundle(bundle.label, bundle.cuts, checkBundle(String(await packageFile(bundle)), bundle.goal, FORMATTERS.js, bundle.cuts));

report(`${SUITES.css.name}, each input alone, in a rule and as a value`, checkCssSuite(fetchSuite(SUITES.css), FORMATTERS.css));
for (const bundle of CSS_BUNDLES) reportBundle(bundle.label, bundle.cuts, checkStyleSheet(String(await packageFile(bundle)), FORMATTERS.css, bundle.cuts));

process.exit(failed ? 1 : 0);
