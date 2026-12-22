// The benchmark's figures as Markdown tables.
import { BODIES } from "./bodies.js";

const LABELS = Object.fromEntries(BODIES.map(({ id, label }) => [id, label]));
const KINDS = { raw: "raw", prettified: "prettified", sliced: "prettified, in slices" };
const ms = (value) => (value < 10 ? value.toFixed(1) : String(Math.round(value)));
const pair = (value) => (value ? `${ms(value.median)} / ${ms(value.worst)}` : "–");
const table = (head, rows) => [head, head.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");

export function markdown({ machine, engines }) {
	const parts = [
		`# Prettify benchmark results`,
		`${machine}. Written by \`scripts/bench-prettify.sh\`; every sample is in \`results.json\`. Times are ms, median / worst.`,
		"Text showing is from the pair's selection to the drawn text, and Longest freeze is the longest time the UI thread was held from then until the editor went quiet. Highlighting `auto` leaves bodies of 75,000 characters or more uncoloured; `enabled` colours and folds them. In slices means the editor's document was built by `src/lib/editorText.js` instead of from one string. The webview's window is uncovered throughout, as the app's is in use.",
	];
	for (const { label, date, userAgent, idle, rows, verdicts, samples } of Object.values(engines)) {
		parts.push(`## ${label}`, `${date}, \`${userAgent}\`, ${rows[0].runs} runs of each case. Longest gap with nothing to do: ${ms(idle)} ms. Runs that never went quiet within 8 s: ${samples.filter((sample) => !sample.settled).length} of ${samples.length}.`);
		parts.push(
			table(
				["Body", "Highlighting", "Text", "Worker round trip", "Load", "Text showing", "Longest freeze", "Longest freeze once showing"],
				rows.map((row) => [LABELS[row.body], row.mode, KINDS[row.kind], pair(row.roundTrip), pair(row.load), pair(row.showing), pair(row.freeze), pair(row.freezeAfter)]),
			),
		);
		const holds = (yes) => (yes ? "yes" : "**no**");
		parts.push(
			table(
				["Body", "Highlighting", "Text", "Target", "Median holds", "Worst holds"],
				verdicts.map((v) => [LABELS[v.body], v.mode, KINDS[v.kind], `${v.measure === "freeze" ? "Freeze" : "Showing"} ≤ ${v.target}`, holds(v.medianHolds), holds(v.worstHolds)]),
			),
		);
	}
	return `${parts.join("\n\n")}\n`;
}
