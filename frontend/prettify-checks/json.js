// JSONTestSuite: a prettified text must hold the same source tokens, and
// JSON.parse must take or refuse it as it did the original.
import fs from "node:fs";
import path from "node:path";

// RFC 8259's tokens. Any other character is a token of its own, so `1 000`
// and `1000`, or `tr ue` and `true`, never read the same.
const TOKEN = /[ \t\r\n]+|"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null|[^]/g;

/** The text's tokens as written, without the whitespace between them. */
export const jsonTokens = (text) => text.match(TOKEN)?.filter((token) => !/^[ \t\r\n]/.test(token)) ?? [];

const valid = (text) => {
	try {
		JSON.parse(text);
		return true;
	} catch {
		return false;
	}
};

/** What differs between a text and its prettified form, or null. */
export function jsonDifference(text, pretty) {
	const before = jsonTokens(text);
	const after = jsonTokens(pretty);
	const at = before.findIndex((token, i) => token !== after[i]);
	if (at >= 0 || before.length !== after.length) {
		const i = at < 0 ? before.length : at;
		return `token ${i} was ${JSON.stringify(before[i])}, now ${JSON.stringify(after[i])}`;
	}
	if (valid(text) !== valid(pretty)) return valid(text) ? "valid JSON became invalid" : "invalid JSON became valid";
	return null;
}

/**
 * Runs the suite in `dir` through `format`, a formatter without the app's
 * whitespace check, which would hide a fault. Each file is read as UTF-8, as
 * the app reads a body, and byte for byte, since many aren't UTF-8.
 */
export function checkJson(dir, format) {
	const files = fs.readdirSync(path.join(dir, "test_parsing")).filter((file) => file.endsWith(".json"));
	const result = { files: files.length, unread: 0, unchanged: 0, failures: [] };
	for (const file of files) {
		const bytes = fs.readFileSync(path.join(dir, "test_parsing", file));
		if (!valid(bytes.toString("utf8"))) result.unread++;
		for (const encoding of ["utf8", "latin1"]) {
			const text = bytes.toString(encoding);
			let difference;
			try {
				const pretty = format(text);
				if (pretty === text) result.unchanged++;
				difference = jsonDifference(text, pretty);
			} catch (error) {
				difference = `the formatter failed: ${error.message}`;
			}
			if (difference) result.failures.push({ file, encoding, difference });
		}
	}
	return result;
}
