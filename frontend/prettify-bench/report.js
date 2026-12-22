// Turns the benchmark's samples into figures and judges them against the
// spec's targets.

/** The spec's targets, in ms. `showing` is by body: selection to prettified text. */
export const TARGETS = {
  showing: { "json-100kb": 50, jquery: 50, "json-1mb": 150, "xml-1mb": 150, "html-1mb": 150, echarts: 150, "json-10mb": 1000, "xml-10mb": 1000, "html-10mb": 1000 },
  freeze: 50,
};

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** A sample's measures: every one is in ms, or null where it doesn't apply. */
export const MEASURES = ["roundTrip", "load", "showing", "freeze", "freezeAfter"];

/** One row per body, mode and kind, each measure as { median, worst }. */
export function summarize(samples) {
  const groups = new Map();
  for (const sample of samples) {
    const key = `${sample.body} ${sample.mode} ${sample.kind}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sample);
  }
  return [...groups.values()].map((group) => {
    const { body, mode, kind } = group[0];
    const row = { body, mode, kind, runs: group.length };
    for (const measure of MEASURES) {
      const values = group.map((sample) => sample[measure]).filter((value) => value != null);
      row[measure] = values.length ? { median: median(values), worst: Math.max(...values) } : null;
    }
    return row;
  });
}

/** Each prettified row against its targets: { body, mode, kind, measure, target, median, worst, medianHolds, worstHolds }. */
export function judge(rows, targets = TARGETS) {
  const verdicts = [];
  for (const row of rows) {
    if (row.kind === "raw") continue;
    for (const [measure, target] of [
      ["showing", targets.showing[row.body]],
      ["freeze", targets.freeze],
    ]) {
      if (target == null) continue;
      const { median, worst } = row[measure];
      verdicts.push({ body: row.body, mode: row.mode, kind: row.kind, measure, target, median, worst, medianHolds: median <= target, worstHolds: worst <= target });
    }
  }
  return verdicts;
}

/** `targets`, each `times` as long: limits for a slow, shared machine, which only a large regression passes. */
export const loosened = (times, { showing, freeze } = TARGETS) => ({
  showing: Object.fromEntries(Object.entries(showing).map(([body, ms]) => [body, ms * times])),
  freeze: freeze * times,
});

/** The verdicts whose median misses, each as a line of text. */
export const misses = (verdicts) =>
  verdicts
    .filter(({ medianHolds }) => !medianHolds)
    .map(({ body, mode, measure, target, median }) => `${body}, highlighting ${mode}: ${measure} ${Math.round(median)} ms, limit ${target}`);
