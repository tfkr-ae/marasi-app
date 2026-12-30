// The Logbook store: the project's findings and test cases, what each still
// needs before the report, and how the Logbook lists them. Every backend
// call goes through the injected `api` (logbookApi.js maps the service's),
// so this module loads under node --test.
import { get, writable } from "svelte/store";
import { plural } from "../lib/ledger/counts.js";
import { sameID } from "../lib/ledger/pairs.js";
import { severityFromScore } from "../lib/severity.js";
import { boundAction } from "../lib/service/boundAction.js";
import { isSuperseded } from "../lib/service/errors.js";

const filled = (text) => !!text?.trim();
const linked = (record) => (record.Requests ?? []).length > 0;

/**
 * The items each kind of record has, in the order a reviewer reads them.
 * A record is Done when every required item is filled.
 */
export const ITEMS = {
  finding: [
    { key: "WriteUp", label: "Writeup", missing: "No writeup", required: true, done: (r) => filled(r.WriteUp) },
    { key: "CVSSVector", label: "CVSS score", missing: "No CVSS", required: true, done: (r) => filled(r.CVSSVector) },
    {
      key: "TreatmentPlan",
      label: "Treatment plan",
      missing: "No treatment plan",
      required: true,
      done: (r) => filled(r.TreatmentPlan),
    },
    { key: "Requests", label: "Linked requests", missing: "No requests", required: true, done: linked },
    { key: "TestCaseID", label: "Test case", required: false, done: (r) => !!r.TestCaseID },
  ],
  testCase: [
    { key: "Note", label: "Note", missing: "No note", required: true, done: (r) => filled(r.Note) },
    { key: "Category", label: "Category", required: false, done: (r) => filled(r.Category) },
    { key: "Requests", label: "Linked requests", required: false, done: linked },
  ],
};

// The item whose absence makes a record Not started.
const STARTED_BY = { finding: "WriteUp", testCase: "Note" };

/**
 * What a record has and lacks: `items` ({ key, label, required, done }),
 * `done` of `total` required items, `status` ("done" or "progress") and
 * `notStarted`, true for an In progress record with no writeup or note.
 */
export function completenessOf(kind, record) {
  const items = ITEMS[kind].map(({ key, label, required, done }) => ({
    key,
    label,
    required,
    done: done(record),
  }));
  const required = items.filter((item) => item.required);
  const done = required.filter((item) => item.done).length;
  return {
    items,
    done,
    total: required.length,
    status: done === required.length ? "done" : "progress",
    notStarted: !items.find((item) => item.key === STARTED_BY[kind]).done,
  };
}

/** Severities from most to least severe. */
export const SEVERITIES = ["Critical", "High", "Medium", "Low", "Informational"];

/** Canonical retest statuses. */
export const RETEST_STATUSES = ["Fixed", "Partial", "Vulnerable"];

const compareRetests = (a, b) => {
  const ta = Date.parse(a?.TestedAt ?? "");
  const tb = Date.parse(b?.TestedAt ?? "");
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
  const sa = String(a?.TestedAt ?? "");
  const sb = String(b?.TestedAt ?? "");
  if (sa !== sb) return sa < sb ? -1 : 1;
  const ia = String(a?.ID ?? "");
  const ib = String(b?.ID ?? "");
  return ia < ib ? -1 : ia > ib ? 1 : 0;
};

/** Retests ordered oldest first by TestedAt, tie-breaking by ID ascending. */
export function sortRetests(retests) {
  if (!Array.isArray(retests) || retests.length === 0) return [];
  return [...retests].sort(compareRetests);
}

/** The finding's latest retest (last in chronological order), or null when none. */
export function latestRetestOf(finding) {
  const sorted = sortRetests(finding?.Retests);
  return sorted.length ? sorted[sorted.length - 1] : null;
}
const rank = (severity) => {
  const at = SEVERITIES.indexOf(severity);
  return at < 0 ? SEVERITIES.length : at;
};

/** The category a test case lists under. */
export const categoryOf = (testCase) => testCase.Category?.trim() || "Uncategorized";
const tagsOf = (testCase) => testCase.Tags ?? [];

function initialFilters() {
  // kind: "all", "findings" or "testCases"; manualKind: the tester picked
  // the kind, so clearing a filter leaves it. status: "all", "progress" or
  // "done". Severities filter findings only, categories and tags test cases.
  return {
    q: "",
    kind: "all",
    manualKind: false,
    severities: [],
    categories: [],
    tags: [],
    status: "all",
  };
}

function initialState() {
  // grouping: findings by "severity" or "none"; test cases by "category",
  // "tag" or "none". open: the record in the workspace as { kind, id,
  // focus }, kind "finding" or "testCase" and focus the key of the item it
  // opened at (or null), or null while the list shows.
  return {
    findings: [],
    testCases: [],
    filters: initialFilters(),
    grouping: { findings: "severity", testCases: "category" },
    open: null,
    // The Back trail: the records the researcher followed links from, as
    // { kind, id }, the last one Back's. Opening a record any other way
    // starts it over.
    trail: [],
    // The modal's edit session, or null while it is closed:
    // { kind, isNew, original, draft, confirming, saving, error }.
    session: null,
    // The inline fix on the open record's fields or chips, or null: an edit
    // session on one item, { kind, id, item, original, draft, focus, auto,
    // seq, leaving, saving, error }. auto: it opened by itself, on arrival
    // or after a save; leaving: a move away is waiting on Keep editing or
    // Discard.
    fix: null,
    // The Link requests popover's edit session on the open record, or null.
    // Separate from `fix` so opening Link never collapses an open chip or
    // text fix above Evidence (nor prompts to discard unsaved text).
    requestsFix: null,
  };
}

const contains = (q, values) => values.some((value) => (value ?? "").toLowerCase().includes(q));

const findingMatches = (q, severitySet) => (f) =>
  (!q ||
    contains(q, [f.Title, f.Severity, f.WriteUp, f.TreatmentPlan]) ||
    (f.Retests ?? []).some((r) => contains(q, [r.Note]))) &&
  (!severitySet || severitySet.has(f.Severity));

const testCaseMatches = (q, categorySet, tagSet) => (t) =>
  (!q || contains(q, [t.Title, t.Description, t.Category, t.Note, ...tagsOf(t)])) &&
  (!categorySet || categorySet.has(categoryOf(t))) &&
  (!tagSet || tagsOf(t).some((tag) => tagSet.has(tag)));

const byStatus = (kind, status) => (record) =>
  status === "all" || completenessOf(kind, record).status === status;

const findingOrder = (a, b) =>
  rank(a.Severity) - rank(b.Severity) || (Number(b.CVSSScore) || 0) - (Number(a.CVSSScore) || 0);
const testCaseOrder = (a, b) => (a.Title ?? "").localeCompare(b.Title ?? "");

function listed(state, filters) {
  const q = filters.q.trim().toLowerCase();
  const severitySet = filters.severities.length ? new Set(filters.severities) : null;
  const categorySet = filters.categories.length ? new Set(filters.categories) : null;
  const tagSet = filters.tags.length ? new Set(filters.tags) : null;
  const findings =
    filters.kind === "testCases"
      ? []
      : state.findings
          .filter(findingMatches(q, severitySet))
          .filter(byStatus("finding", filters.status))
          .sort(findingOrder);
  const testCases =
    filters.kind === "findings"
      ? []
      : state.testCases
          .filter(testCaseMatches(q, categorySet, tagSet))
          .filter(byStatus("testCase", filters.status))
          .sort(testCaseOrder);
  return { findings, testCases };
}

// Per-filters memoization cache so editing a draft/fix or opening/closing a
// record does not re-filter, re-sort and re-group every finding & test case
// on every keystroke across all Logbook views.
const derivedCache = new WeakMap();

function cacheFor(state) {
  const filters = state.filters;
  let entry = derivedCache.get(filters);
  if (!entry || entry.findings !== state.findings || entry.testCases !== state.testCases) {
    entry = {
      findings: state.findings,
      testCases: state.testCases,
      filtered: null,
      anyStatus: null,
      severityCounts: null,
      testCaseCounts: null,
      groupsFindingsBy: null,
      groupsTestCasesBy: null,
      groups: null,
    };
    derivedCache.set(filters, entry);
  }
  return entry;
}

/** The records the Logbook lists, in order: { findings, testCases }. */
export function filteredOf(state) {
  const cache = cacheFor(state);
  if (!cache.filtered) cache.filtered = listed(state, state.filters);
  return cache.filtered;
}

/** The same list with any status, for the status toggle's counts. */
export function anyStatusOf(state) {
  const cache = cacheFor(state);
  if (!cache.anyStatus) cache.anyStatus = listed(state, { ...state.filters, status: "all" });
  return cache.anyStatus;
}

/**
 * Findings per severity, { Critical: n, … }, of those the search and status
 * leave. The severity filter itself is ignored, so each severity still
 * shows what picking it would add.
 */
export function severityCountsOf(state) {
  const cache = cacheFor(state);
  if (cache.severityCounts) return cache.severityCounts;
  const { findings } = listed(state, { ...state.filters, kind: "all", severities: [] });
  const counts = Object.fromEntries(SEVERITIES.map((severity) => [severity, 0]));
  for (let i = 0; i < findings.length; i++) {
    const sev = findings[i].Severity;
    if (sev in counts) counts[sev]++;
  }
  cache.severityCounts = counts;
  return counts;
}

const sortedSet = (values) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
/**
 * The category and tag menus' options: every category and tag in the
 * Logbook, as { value, count }, counting the test cases the search, status
 * and the other menu leave.
 */
export function testCaseCountsOf(state) {
  const cache = cacheFor(state);
  if (cache.testCaseCounts) return cache.testCaseCounts;
  const count = (patch, valuesOf) => {
    const { testCases } = listed(state, { ...state.filters, kind: "all", ...patch });
    const universe = new Set();
    for (let i = 0; i < state.testCases.length; i++) {
      for (const v of valuesOf(state.testCases[i])) universe.add(v);
    }
    const hits = new Map();
    for (let i = 0; i < testCases.length; i++) {
      const seen = new Set(valuesOf(testCases[i]));
      for (const v of seen) hits.set(v, (hits.get(v) ?? 0) + 1);
    }
    return [...universe]
      .sort((a, b) => a.localeCompare(b))
      .map((value) => ({ value, count: hits.get(value) ?? 0 }));
  };
  cache.testCaseCounts = {
    categories: count({ categories: [] }, (t) => [categoryOf(t)]),
    tags: count({ tags: [] }, tagsOf),
  };
  return cache.testCaseCounts;
}

const nonEmpty = (groups) => groups.filter((group) => group.items.length);

// Groups `items`, already in list order, `by` "severity", "category", "tag"
// or "none", in a single O(N) pass.
function grouping(items, by) {
  if (by === "severity") {
    const buckets = new Map(SEVERITIES.map((severity) => [severity, []]));
    const unrated = [];
    for (const item of items) (buckets.get(item.Severity) ?? unrated).push(item);
    const out = nonEmpty([...buckets].map(([severity, rated]) => ({ key: severity, title: severity, items: rated })));
    if (unrated.length) out.push({ key: "#none", title: "No severity", items: unrated });
    return out;
  }
  if (by === "category") {
    const buckets = new Map();
    for (let i = 0; i < items.length; i++) {
      const cat = categoryOf(items[i]);
      let bucket = buckets.get(cat);
      if (!bucket) {
        bucket = [];
        buckets.set(cat, bucket);
      }
      bucket.push(items[i]);
    }
    return [...buckets.keys()]
      .sort((a, b) => a.localeCompare(b))
      .map((category) => ({ key: category, title: category, items: buckets.get(category) }));
  }
  if (by === "tag") {
    const buckets = new Map();
    const untagged = [];
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      const tags = tagsOf(t);
      if (!tags.length) {
        untagged.push(t);
        continue;
      }
      const seen = tags.length > 1 ? new Set(tags) : tags;
      for (const tag of seen) {
        let bucket = buckets.get(tag);
        if (!bucket) {
          bucket = [];
          buckets.set(tag, bucket);
        }
        bucket.push(t);
      }
    }
    const out = [...buckets.keys()]
      .sort((a, b) => a.localeCompare(b))
      .map((tag) => ({ key: `#${tag}`, title: tag, items: buckets.get(tag) }));
    if (untagged.length) out.push({ key: "#none", title: "No tags", items: untagged });
    return out;
  }
  return nonEmpty([{ key: "all", title: null, items }]);
}

/**
 * The listed records in their groups: { findings, testCases }, each a list
 * of { key, title, items }. Without grouping there is one group, titled
 * null. Grouped by tag, a test case sits under each of its tags.
 */
export function groupsOf(state) {
  const cache = cacheFor(state);
  if (
    cache.groups &&
    cache.groupsFindingsBy === state.grouping.findings &&
    cache.groupsTestCasesBy === state.grouping.testCases
  ) {
    return cache.groups;
  }
  const { findings, testCases } = filteredOf(state);
  cache.groupsFindingsBy = state.grouping.findings;
  cache.groupsTestCasesBy = state.grouping.testCases;
  cache.groups = {
    findings: grouping(findings, state.grouping.findings),
    testCases: grouping(testCases, state.grouping.testCases),
  };
  return cache.groups;
}

const recordsOf = (state, kind) => (kind === "finding" ? state.findings : state.testCases);
const listOf = (kind) => (kind === "finding" ? "findings" : "testCases");

/**
 * The open record as { kind, record, focus }, focus the key of the item it
 * opened at or null, or null when the list shows.
 */
export function openRecordOf(state) {
  if (!state.open) return null;
  const record = recordsOf(state, state.open.kind).find((r) => r.ID === state.open.id);
  return record ? { kind: state.open.kind, record, focus: state.open.focus ?? null } : null;
}

/**
 * The records linked to `record`, as [{ kind, record }], whatever the
 * filters: a finding's test case, or a test case's findings, most severe
 * first.
 */
export function linkedOf(state, kind, record) {
  if (kind === "finding")
    return state.testCases
      .filter((t) => sameID(t.ID, record.TestCaseID))
      .map((t) => ({ kind: "testCase", record: t }));
  return state.findings
    .filter((f) => sameID(f.TestCaseID, record.ID))
    .sort(findingOrder)
    .map((f) => ({ kind: "finding", record: f }));
}

/**
 * The record Next opens, as { kind, record }: the one after the open record
 * in the order the tester sees, the findings then the test cases in their
 * groups, wrapping to the top. A test case under several tags counts at its
 * first. With no status filter it skips Done records. Null with nothing
 * open or nothing else to go to.
 */
export const nextOf = (state) => stepOf(state, 1);

/** The record Previous opens: as nextOf, the other way, wrapping to the end. */
export const previousOf = (state) => stepOf(state, -1);

function stepOf(state, delta) {
  if (!state.open) return null;
  const groups = groupsOf(state);
  const seen = new Set();
  const list = [
    ...groups.findings.flatMap((g) => g.items.map((record) => ({ kind: "finding", record }))),
    ...groups.testCases.flatMap((g) => g.items.map((record) => ({ kind: "testCase", record }))),
  ].filter(({ kind, record }) => {
    const key = `${kind}:${record.ID}`;
    return !seen.has(key) && seen.add(key);
  });
  if (delta < 0) list.reverse();
  const isOpen = ({ kind, record }) => kind === state.open.kind && record.ID === state.open.id;
  const at = list.findIndex(isOpen);
  const after = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))];
  const skipDone = state.filters.status === "all";
  return (
    after.find(
      (entry) =>
        !isOpen(entry) && (!skipDone || completenessOf(entry.kind, entry.record).status !== "done"),
    ) ?? null
  );
}

/**
 * What an export of the whole Logbook holds, in report order: findings by
 * severity then score, test cases as the service lists them (none when
 * `includeTestCases` is false). Also the findings per severity, the linked
 * requests and artifacts as `evidence`, and the `gaps`, each missing
 * required item as { kind, record, key, label }, item by item, with
 * `gapGroups` as [{ label, items }].
 */
export function reportOf(state, { includeTestCases = true } = {}) {
  const findings = [...state.findings].sort(findingOrder);
  const testCases = includeTestCases ? [...state.testCases] : [];
  const evidence = [...findings, ...testCases].reduce(
    (n, r) => n + (r.Requests ?? []).length + (r.Artifacts ?? []).length,
    0,
  );
  const gapsIn = (kind, records) =>
    ITEMS[kind]
      .filter((item) => item.required)
      .map((item) => ({
        label: item.missing,
        items: records
          .filter((record) => !item.done(record))
          .map((record) => ({ kind, record, key: item.key, label: item.missing })),
      }));
  const gapGroups = nonEmpty([...gapsIn("finding", findings), ...gapsIn("testCase", testCases)]);
  return {
    findings,
    testCases,
    severityCounts: Object.fromEntries(
      SEVERITIES.map((severity) => [severity, findings.filter((f) => f.Severity === severity).length]),
    ),
    evidence,
    gaps: gapGroups.flatMap((group) => group.items),
    gapGroups,
  };
}

// The edit session behind the finding and test case modal. Opening a record
// copies it to `draft`; New starts a blank one. Fields, linked requests and
// artifacts are all staged on the draft, and only Save writes them.

// A new record's draft, before anything is entered.
function blankOf(kind, { requestIds = [], testCaseId = null } = {}) {
  if (kind === "finding")
    return {
      Title: "",
      Severity: "Medium",
      CVSSVector: "",
      CVSSScore: 0,
      TestCaseID: testCaseId,
      WriteUp: "",
      TreatmentPlan: "",
      Requests: [...requestIds],
      Artifacts: [],
      Retests: [],
    };
  return {
    Title: "",
    Description: "",
    Category: "",
    Tags: [],
    Note: "",
    Requests: [...requestIds],
    Artifacts: [],
  };
}

// The fields a session compares, with their labels in the change list.
const FIELDS = {
  finding: [
    ["Title", "Title"],
    ["Severity", "Severity"],
    ["CVSSVector", "CVSS"],
    ["TestCaseID", "Test case"],
    ["WriteUp", "Writeup"],
    ["TreatmentPlan", "Treatment plan"],
  ],
  testCase: [
    ["Title", "Title"],
    ["Category", "Category"],
    ["Tags", "Tags"],
    ["Description", "Description"],
    ["Note", "Note"],
  ],
};

const same = (a, b) => {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (typeof a !== "object" || typeof b !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
};
const missingFrom = (list, other) => {
  if (list.length + other.length <= 16) return list.filter((x) => !other.includes(x));
  const otherSet = new Set(other);
  return list.filter((x) => !otherSet.has(x));
};
const artifactIds = (record) => (record.Artifacts ?? []).map((a) => a.ID);

/**
 * What the session's draft changed, as short phrases for the footer and
 * the close prompt: field labels, then "+1 request", "−2 artifacts" and so on.
 */
export function changesOf(session) {
  if (!session) return [];
  const { kind, original, draft } = session;
  const out = FIELDS[kind].filter(([key]) => !same(original[key], draft[key])).map(([, label]) => label);
  const counted = (word, before, after) => {
    const added = missingFrom(after, before).length;
    const removed = missingFrom(before, after).length;
    if (added) out.push(`+${plural(added, word)}`);
    if (removed) out.push(`−${plural(removed, word)}`);
  };
  counted("request", original.Requests ?? [], draft.Requests ?? []);
  counted("artifact", artifactIds(original), artifactIds(draft));
  return out;
}

/** Whether the session's draft differs from what was opened. */
export const isDirty = (session) => changesOf(session).length > 0;

/** Whether the record modal or an inline fix holds changes not yet saved. */
export const hasUnsavedEdits = (state) =>
  Boolean((state.fix && isDirty(state.fix)) || (state.requestsFix && isDirty(state.requestsFix)) || (state.session && isDirty(state.session)));

// The fields an inline fix on each item may change. A CVSS fix carries the
// score and the severity the score sets; a requests fix only the links.
const FIX_FIELDS = {
  WriteUp: ["WriteUp"],
  TreatmentPlan: ["TreatmentPlan"],
  Note: ["Note"],
  Category: ["Category"],
  CVSSVector: ["CVSSVector", "CVSSScore", "Severity"],
  TestCaseID: ["TestCaseID"],
  Requests: [],
};

// The key of the record's first missing required item, or null when it is Done.
const firstMissingOf = (kind, record) =>
  completenessOf(kind, record).items.find((item) => item.required && !item.done)?.key ?? null;

// A record as a session copies it, its lists its own.
const copyOf = (kind, record) => ({
  ...structuredClone(record),
  Requests: [...(record.Requests ?? [])],
  Artifacts: [...(record.Artifacts ?? [])],
  ...(kind === "finding" ? { Retests: structuredClone(record.Retests ?? []) } : {}),
  ...(kind === "testCase" ? { Tags: [...(record.Tags ?? [])] } : {}),
});

// A list `mine` once `theirs` moved from `base`: what left `base` leaves,
// what joined it joins, by `idOf`. Also whether that touched `mine`.
function followList(base, theirs, mine, idOf = (x) => x) {
  const ids = (list) => list.map(idOf);
  const gone = missingFrom(ids(base), ids(theirs));
  const added = theirs.filter((x) => !ids(base).includes(idOf(x)) && !ids(mine).includes(idOf(x)));
  const next = [...mine.filter((x) => !gone.includes(idOf(x))), ...added];
  return { next, touched: added.length > 0 || next.length - added.length < mine.length };
}

// The modal's session on a record that changed elsewhere to `after`: the
// original becomes `after`, every field and link the draft left as it was
// follows, and the input stays. `remote` turns "changed" when the change
// touched the input.
function rebased(session, after) {
  const { kind, original, draft } = session;
  const theirs = copyOf(kind, after);
  const next = { ...draft };
  for (const key of Object.keys(theirs))
    if (key !== "Requests" && key !== "Artifacts" && same(draft[key], original[key])) next[key] = theirs[key];
  const fieldTouched = FIELDS[kind].some(([key]) => !same(theirs[key], original[key]) && !same(theirs[key], draft[key]));
  const requests = followList(original.Requests ?? [], theirs.Requests, draft.Requests ?? []);
  const artifacts = followList(original.Artifacts ?? [], theirs.Artifacts, draft.Artifacts ?? [], (a) => a.ID);
  next.Requests = requests.next;
  next.Artifacts = artifacts.next;
  const touched = isDirty(session) && (fieldTouched || requests.touched || artifacts.touched);
  return { ...session, original: theirs, draft: next, remote: touched ? "changed" : session.remote ?? null };
}

// A session that creates `draft` again, its record deleted elsewhere: a
// new record with the draft's fields and links; uploaded artifacts went
// with the record, staged ones stay.
function recreated(kind, draft) {
  const { ID, CreatedAt, Retests, ...fields } = draft;
  return {
    kind,
    isNew: true,
    original: blankOf(kind),
    draft: {
      ...fields,
      ...(kind === "finding" ? { Retests: [] } : {}),
      Artifacts: (draft.Artifacts ?? []).filter((a) => a.File),
    },
    confirming: false,
    saving: false,
    error: null,
    remote: "deleted",
  };
}

// The state without the record of `kind` with `id`: out of its list, out
// of the workspace and its fix, and a test case out of the findings that
// named it.
function removed(state, kind, id) {
  const list = listOf(kind);
  const wasOpen = state.open?.kind === kind && state.open?.id === id;
  const fixed = state.fix?.kind === kind && state.fix?.id === id;
  const reqFixed = state.requestsFix?.kind === kind && state.requestsFix?.id === id;
  return {
    ...state,
    [list]: state[list].filter((r) => r.ID !== id),
    ...(kind === "testCase"
      ? { findings: state.findings.map((f) => (sameID(f.TestCaseID, id) ? { ...f, TestCaseID: null } : f)) }
      : {}),
    open: wasOpen ? null : state.open,
    trail: wasOpen ? [] : state.trail,
    fix: fixed ? null : state.fix,
    requestsFix: reqFixed ? null : state.requestsFix,
  };
}

// How long the Logbook waits after another client's bulk change
// (traffic.changed) before reading the records it touched, so a burst reads
// each once.
const TRAFFIC_SETTLE_MS = 300;

/** The service's link target kinds as the store names them. */
export const TARGET_KINDS = { finding: "finding", test_case: "testCase" };

export function createLogbookStore(api, timers = globalThis) {
  const store = writable(initialState());

  // Reads race the changes applied here, so one clock orders both. Each
  // local change to a record (an event, a bulk delete, this app's own
  // write) stamps it in `changed`; each read takes a tick as it starts
  // (`lastRead` per record, `listRead` for the lists). A read's snapshot of
  // a record applies only when nothing changed the record and no newer read
  // of it started since. A deletion also stamps `deleted`: a record missing
  // here is gone only when deleted after the read started, else not loaded
  // yet, and the read adds it. `clear` starts a new `epoch`, dropping every
  // read.
  let clock = 0;
  let epoch = 0;
  let listRead = 0;
  const changed = new Map();
  const deleted = new Map();
  const lastRead = new Map();
  const keyOf = (kind, id) => `${kind} ${id}`;
  const touch = (kind, id) => changed.set(keyOf(kind, id), ++clock);
  const tombstone = (kind, id) => {
    touch(kind, id);
    deleted.set(keyOf(kind, id), clock);
  };
  const changedSince = (kind, id, at) => (changed.get(keyOf(kind, id)) ?? 0) > at;
  const deletedSince = (kind, id, at) => (deleted.get(keyOf(kind, id)) ?? 0) > at;
  const newerRead = (kind, id, at) => Math.max(listRead, lastRead.get(keyOf(kind, id)) ?? 0) > at;

  /**
   * Reads the project's findings and test cases. A record changed here
   * while the lists were on their way keeps its change and is read again.
   */
  async function populate() {
    const at = (listRead = ++clock);
    const started = epoch;
    stale.clear();
    timers.clearTimeout(staleTimer);
    staleTimer = null;
    const [findings, testCases] = await Promise.all([api.listFindings(), api.listTestCases()]);
    if (started !== epoch || listRead !== at) return;
    store.update((state) =>
      refreshFix({
        ...state,
        findings: mergedRead("finding", at, findings, state.findings),
        testCases: mergedRead("testCase", at, testCases, state.testCases),
      }),
    );
  }

  // The list read at `at` over the `local` one: the read's record where
  // nothing changed it since, else the local record, or the read's when
  // none is listed and no deletion followed the read. A record changed
  // since is read again.
  function mergedRead(kind, at, read, local) {
    const fresh = (id) => !changedSince(kind, id, at) && !newerRead(kind, id, at);
    const localOf = new Map(local.map((r) => [String(r.ID), r]));
    const readIds = new Set(read.map((r) => String(r.ID)));
    const kept = (r) => (fresh(r.ID) ? r : (localOf.get(String(r.ID)) ?? (deletedSince(kind, r.ID, at) ? null : r)));
    const next = read.flatMap((r) => kept(r) ?? []);
    const added = local.filter((r) => !readIds.has(String(r.ID)) && !fresh(r.ID));
    for (const r of [...next, ...added]) if (changedSince(kind, r.ID, at)) markStale(kind, r.ID);
    return [...added, ...next];
  }

  // Reads the "finding" or "testCase" with `id` again and applies it by
  // `apply(record)` under the clock's rule. A read a local change overtook
  // asks again once traffic settles; one a newer read or a deletion
  // overtook is dropped.
  async function reread(kind, id, apply) {
    const at = ++clock;
    const started = epoch;
    lastRead.set(keyOf(kind, id), at);
    const record = await (kind === "finding" ? api.getFinding(id) : api.getTestCase(id));
    if (started !== epoch || newerRead(kind, id, at) || deletedSince(kind, id, at)) return;
    if (changedSince(kind, id, at)) markStale(kind, id);
    else apply(record);
  }

  /**
   * Reads the lists again after a stream reset (expired or invalid): the
   * records are replaced, while the filters, the open record, the modal's
   * edit session and an inline fix with input stay.
   */
  const resync = populate;

  /** Reads the "finding" or "testCase" with `id` again, such as before Edit. */
  async function reload(kind, id) {
    await reread(kind, id, (record) => keep(kind, record, { read: true }));
  }

  /**
   * Links the request to the "finding" or "testCase" at once, outside an
   * edit session, as the Ledger's finding and test case menus do.
   */
  async function linkNow(kind, id, request) {
    await BINDINGS[kind].link(id, request);
    applyLink(kind, id, request, true);
  }

  /** Unlinks the request from the "finding" or "testCase" at once. */
  async function unlinkNow(kind, id, request) {
    await BINDINGS[kind].unlink(id, request);
    applyLink(kind, id, request, false);
  }

  // In-memory cache of fetched artifacts (by string ID), bounded and cleared
  // on project switch or artifact removal so inline Markdown images and
  // ArtifactPreview reuse one fetch without leaking across projects.
  const ARTIFACT_CACHE_LIMIT = 64;
  const artifactCache = new Map();

  function readArtifact(id) {
    const key = String(id);
    if (artifactCache.has(key)) {
      const hit = artifactCache.get(key);
      // Touch entry to keep recently used artifacts warm.
      artifactCache.delete(key);
      artifactCache.set(key, hit);
      return hit;
    }
    const pending = Promise.resolve()
      .then(() => api.getArtifact(id))
      .catch((error) => {
        if (artifactCache.get(key) === pending) artifactCache.delete(key);
        throw error;
      });
    artifactCache.set(key, pending);
    if (artifactCache.size > ARTIFACT_CACHE_LIMIT) {
      const oldest = artifactCache.keys().next().value;
      artifactCache.delete(oldest);
    }
    return pending;
  }

  // Forgets the project's records and the Logbook's filters, and ignores
  // lists still on their way, before another project opens.
  function clear() {
    epoch++;
    listRead = 0;
    changed.clear();
    deleted.clear();
    lastRead.clear();
    deletingRetests.clear();
    artifactCache.clear();
    pending = null;
    stale.clear();
    timers.clearTimeout(staleTimer);
    staleTimer = null;
    store.set(initialState());
  }

  // The move away an unsaved inline fix is holding until Discard.
  let pending = null;

  // Runs `move` at once unless an inline fix (field/chip or requests) has
  // unsaved input; then the fix asks first (leaving) and Discard runs it.
  // `slots` defaults to both fixes; a single-slot guard (such as starting
  // another field fix, or closing the requests popover with Esc) checks
  // only that slot. Returns whether it ran.
  function guardedSlots(slots, move) {
    const state = get(store);
    const dirty = slots.filter((slot) => state[slot] && isDirty(state[slot]));
    if (dirty.length) {
      pending = { move, slots: dirty };
      store.update((s) => {
        const next = { ...s };
        for (const slot of dirty) next[slot] = { ...s[slot], leaving: true };
        return next;
      });
      return false;
    }
    pending = null;
    move();
    return true;
  }

  const guarded = (move) => guardedSlots(["fix", "requestsFix"], move);

  let fixSeq = 0;
  const fixOf = (kind, record, item, { focus = false, auto = false, seq = ++fixSeq } = {}) => {
    const copy = copyOf(kind, record);
    return {
      kind,
      id: record.ID,
      item,
      isNew: false,
      original: copy,
      draft: structuredClone(copy),
      focus,
      auto,
      seq,
      leaving: false,
      saving: false,
      error: null,
    };
  };

  // The fix a record opens on: `item` when asked for, else its first
  // missing required item, or none when it is Done.
  function arrivalFixes(state, kind, id, item) {
    const record = recordsOf(state, kind).find((r) => r.ID === id);
    const at = record && (item ?? firstMissingOf(kind, record));
    if (!at) return { fix: null, requestsFix: null };
    const opened = fixOf(kind, record, at, { auto: true });
    return at === "Requests" ? { fix: null, requestsFix: opened } : { fix: opened, requestsFix: null };
  }

  // After the lists change, a fix with no input follows its record: an
  // automatic one moves on from an item that is now filled.
  function refreshFix(state) {
    let { fix, requestsFix } = state;
    if (fix && !fix.saving && !isDirty(fix)) {
      const record = recordsOf(state, fix.kind).find((r) => r.ID === fix.id);
      if (!record || !state.open) {
        fix = null;
      } else {
        const filledNow = ITEMS[fix.kind].find((i) => i.key === fix.item)?.done(record);
        const item = fix.auto && filledNow ? firstMissingOf(fix.kind, record) : fix.item;
        if (!item) {
          fix = null;
        } else if (item === "Requests") {
          fix = null;
          if (!requestsFix) requestsFix = fixOf(fix.kind, record, "Requests", { focus: false, auto: true });
        } else {
          fix = fixOf(fix.kind, record, item, { focus: false, auto: fix.auto, seq: item === fix.item ? fix.seq : ++fixSeq });
        }
      }
    }
    if (requestsFix && !requestsFix.saving && !isDirty(requestsFix)) {
      const record = recordsOf(state, requestsFix.kind).find((r) => r.ID === requestsFix.id);
      if (!record || !state.open) {
        requestsFix = null;
      } else {
        const filledNow = ITEMS[requestsFix.kind].find((i) => i.key === "Requests")?.done(record);
        if (requestsFix.auto && filledNow) {
          const reqKind = requestsFix.kind;
          requestsFix = null;
          if (!fix) {
            const next = firstMissingOf(reqKind, record);
            if (next && next !== "Requests") fix = fixOf(reqKind, record, next, { focus: false, auto: true });
          }
        } else {
          requestsFix = fixOf(requestsFix.kind, record, "Requests", { focus: false, auto: requestsFix.auto, seq: requestsFix.seq });
        }
      }
    }
    if (fix === state.fix && requestsFix === state.requestsFix) return state;
    return { ...state, fix, requestsFix };
  }

  // Any change to the filters closes the open record, back to the list.
  function setFilters(change) {
    const before = get(store).filters;
    const filters = change(before);
    if (JSON.stringify(filters) === JSON.stringify(before)) return;
    guarded(() => store.update((state) => ({ ...state, filters, open: null, fix: null, requestsFix: null, trail: [] })));
  }

  /**
   * Opens the record in the workspace, with its inline fix on the item
   * `focus` (an ITEMS key, such as a missing one the export review points
   * to) when given, else on its first missing required item. Asks first
   * while an inline fix has unsaved input.
   */
  const open = (kind, id, focus = null) =>
    guarded(() => store.update((state) => opening({ ...state, trail: [] }, kind, id, focus)));

  const opening = (state, kind, id, focus = null) => ({
    ...state,
    open: { kind, id, focus },
    ...arrivalFixes(state, kind, id, focus),
  });

  /**
   * Opens a record linked to the open one (a finding's test case, or one
   * of a test case's findings), so that Back returns to the open one.
   * Asks first like open.
   */
  const openLinked = (kind, id) =>
    guarded(() =>
      store.update((state) => {
        const from = state.open && { kind: state.open.kind, id: state.open.id };
        return opening({ ...state, trail: from ? [...state.trail, from] : state.trail }, kind, id);
      }),
    );

  /**
   * Back: reopens the last record on the trail that is still listed,
   * skipping any deleted since, or closes to the list when none is left.
   * Asks first like open.
   */
  const back = () =>
    guarded(() =>
      store.update((state) => {
        const trail = [...state.trail];
        while (trail.length) {
          const { kind, id } = trail.pop();
          if (recordsOf(state, kind).some((r) => r.ID === id)) return opening({ ...state, trail }, kind, id);
        }
        return { ...state, open: null, fix: null, requestsFix: null, trail: [] };
      }),
    );

  /** Closes the open record, back to the list. Asks first like open. */
  const close = () => guarded(() => store.update((state) => ({ ...state, open: null, fix: null, requestsFix: null, trail: [] })));

  /**
   * Opens the record Next goes to and returns it, or null when there is
   * none or an unsaved inline fix asks first.
   */
  function openNext() {
    return openTarget(nextOf(get(store)));
  }

  /** Opens the record Previous goes to, as openNext. */
  function openPrevious() {
    return openTarget(previousOf(get(store)));
  }

  function openTarget(target) {
    if (!target) return null;
    return open(target.kind, target.record.ID) ? target : null;
  }

  /** Sets the search text. */
  const setQuery = (q) => setFilters((filters) => ({ ...filters, q }));

  /** Lists "all", only In progress ("progress") or only "done" records. */
  const setStatus = (status) => setFilters((filters) => ({ ...filters, status }));

  /**
   * Shows "all", "findings" or "testCases", and drops the filters that
   * don't apply to it. "all" drops them all, since each narrows to one
   * kind. A kind other than "all" counts as chosen by hand.
   */
  const setKind = (kind) =>
    setFilters((filters) => ({
      ...filters,
      kind,
      manualKind: kind !== "all",
      severities: kind === "findings" ? filters.severities : [],
      categories: kind === "testCases" ? filters.categories : [],
      tags: kind === "testCases" ? filters.tags : [],
    }));

  // The kind once the contextual filters are cleared: both, unless the
  // tester chose it.
  const unnarrowed = (filters) => (filters.manualKind ? filters.kind : "all");

  /**
   * Filters findings by severity. Any severity narrows the kind to
   * findings and clears the category and tag filters.
   */
  const setSeverities = (severities) =>
    setFilters((filters) =>
      severities.length
        ? { ...filters, severities, categories: [], tags: [], kind: "findings" }
        : { ...filters, severities, kind: unnarrowed(filters) },
    );

  // A category or tag narrows the kind to test cases and clears the
  // severity filter.
  const setTestCaseFilter = (patch) =>
    setFilters((filters) => {
      const next = { ...filters, ...patch };
      return next.categories.length || next.tags.length
        ? { ...next, severities: [], kind: "testCases" }
        : { ...next, kind: unnarrowed(filters) };
    });

  /** Filters test cases by category ("Uncategorized" for none). */
  const setCategories = (categories) => setTestCaseFilter({ categories });

  /** Filters test cases to those with any of the tags. */
  const setTags = (tags) => setTestCaseFilter({ tags });

  /** Clears the search and every filter. */
  const clearFilters = () => setFilters(() => initialFilters());

  /** Groups "findings" or "testCases" `by` one of the ways grouping allows. */
  const setGrouping = (list, by) =>
    store.update((state) => ({ ...state, grouping: { ...state.grouping, [list]: by } }));

  const setSession = (session) => store.update((state) => ({ ...state, session }));

  function begin(kind, original) {
    setSession({
      kind,
      isNew: !original.ID,
      original,
      draft: structuredClone(original),
      confirming: false,
      saving: false,
      error: null,
    });
  }

  /**
   * Starts a new "finding" or "testCase" in the edit session, pre-filled
   * with `requestIds` and, for a finding, `testCaseId`. Nothing is created
   * until Save.
   */
  const startNew = (kind, preset) => begin(kind, blankOf(kind, preset));

  /** Opens the "finding" or "testCase" with `id` in the edit session. */
  function edit(kind, id) {
    const record = recordsOf(get(store), kind).find((r) => r.ID === id);
    if (!record) return;
    begin(kind, copyOf(kind, record));
  }

  // The modal's session sits in the "session" slot and an inline fix in
  // "fix"; both stage on a draft and save through the same path.

  // Changes the draft in `slot` with `change(draft)`.
  const updateIn = (slot, change) =>
    store.update((state) =>
      state[slot] ? { ...state, [slot]: { ...state[slot], draft: change(state[slot].draft) } } : state,
    );
  const updateSession = (change) => updateIn("session", change);

  const patchDraft = (slot, patch) =>
    store.update((state) => {
      const session = state[slot];
      if (!session) return state;
      const draft = { ...session.draft, ...patch };
      if (session.kind === "finding" && "CVSSScore" in patch && patch.CVSSScore !== session.draft.CVSSScore && draft.CVSSVector)
        draft.Severity = severityFromScore(draft.CVSSScore) ?? draft.Severity;
      return { ...state, [slot]: { ...session, draft } };
    });

  const linkIn = (slot, id) =>
    updateIn(slot, (draft) => (draft.Requests.includes(id) ? draft : { ...draft, Requests: [...draft.Requests, id] }));
  const unlinkIn = (slot, id) => updateIn(slot, (draft) => ({ ...draft, Requests: draft.Requests.filter((r) => r !== id) }));

  /** Changes fields on the draft. On a finding, a new score with a vector sets the severity. */
  const updateDraft = (patch) => patchDraft("session", patch);

  /** Stages a link to the request with `id`. */
  const linkRequest = (id) => linkIn("session", id);

  /** Stages unlinking the request with `id`. */
  const unlinkRequest = (id) => unlinkIn("session", id);

  let stagedSeq = 0;

  /** Stages `files` (File objects) to upload on Save. */
  const addArtifacts = (files) =>
    updateSession((draft) => ({
      ...draft,
      Artifacts: [
        ...draft.Artifacts,
        ...Array.from(files).map((file) => ({
          ID: `staged-${++stagedSeq}`,
          Filename: file.name,
          MimeType: file.type || "application/octet-stream",
          Size: file.size,
          File: file,
        })),
      ],
    }));

  /** Stages removing the artifact with `id`; a staged one just goes. */
  const removeArtifact = (id) =>
    updateSession((draft) => ({ ...draft, Artifacts: draft.Artifacts.filter((a) => a.ID !== id) }));

  /** Takes back removing the record's artifact with `id`. */
  const restoreArtifact = (id) =>
    store.update((state) => {
      const session = state.session;
      const artifact = session?.original.Artifacts.find((a) => a.ID === id);
      if (!artifact || session.draft.Artifacts.some((a) => a.ID === id)) return state;
      return { ...state, session: { ...session, draft: { ...session.draft, Artifacts: [...session.draft.Artifacts, artifact] } } };
    });

  const patchIn = (slot, patch) =>
    store.update((state) => (state[slot] ? { ...state, [slot]: { ...state[slot], ...patch } } : state));
  const patchSession = (patch) => patchIn("session", patch);

  /** Closes the session without saving. Makes no calls. */
  const discard = () => setSession(null);

  /**
   * X, Esc and a click outside: closes a clean session at once
   * ("closed") and asks on a dirty one ("confirm").
   */
  function requestClose() {
    const session = get(store).session;
    if (!session) return "closed";
    if (session.saving) return "busy";
    if (!isDirty(session)) {
      discard();
      return "closed";
    }
    patchSession({ confirming: true });
    return "confirm";
  }

  /** Dismisses the close prompt, back to the draft. */
  const keepEditing = () => patchSession({ confirming: false });

  // Puts the saved (or, with `read`, the reread) record in its list,
  // replacing the old copy.
  const keep = (kind, record, { read = false } = {}) =>
    store.update((state) => {
      if (!read) touch(kind, record.ID);
      const list = listOf(kind);
      const others = state[list].filter((r) => r.ID !== record.ID);
      const exists = others.length < state[list].length;
      const next = exists ? state[list].map((r) => (r.ID === record.ID ? record : r)) : [record, ...others];
      return refreshFix({ ...state, [list]: next });
    });

  // Changes written elsewhere (logbookEvents.js). Each updates the lists,
  // then the edit session and inline fix on that record follow it.

  // Records this app is deleting: their deleted events are its own.
  const deleting = new Set();
  const deletingRetests = new Set();

  // The modal's session and an inline fix with input, once the record of
  // `kind` with `id` went from `before` to `after` (null when deleted)
  // elsewhere. The researcher's input stays; what they left follows the
  // change. `remote` says what happened: "changed" when the change touched
  // input, "deleted" when the record went (Save then creates it again).
  function followed(state, kind, id, before, after) {
    let { session, fix, requestsFix } = state;
    const mine = (slot) => slot && slot.kind === kind && sameID(slot.original?.ID ?? slot.id, id);
    if (mine(session) && !session.isNew && !session.saving && !deleting.has(id))
      session = after ? rebased(session, after) : recreated(kind, session.draft);
    const dirtyFix = mine(fix) && isDirty(fix) && !fix.saving && !deleting.has(id);
    const dirtyReq = mine(requestsFix) && isDirty(requestsFix) && !requestsFix.saving && !deleting.has(id);
    if (after) {
      if (dirtyFix) {
        const touched = FIX_FIELDS[fix.item].some((key) => !same(after[key], fix.original[key]) && !same(after[key], fix.draft[key]));
        if (touched) fix = { ...fix, remote: "changed" };
        else if (kind === "finding" && !same(after.Retests ?? [], fix.original.Retests ?? [])) {
          const nextRetests = structuredClone(after.Retests ?? []);
          fix = {
            ...fix,
            original: { ...fix.original, Retests: nextRetests },
            draft: { ...fix.draft, Retests: structuredClone(nextRetests) },
          };
        }
      }
      if (dirtyReq) {
        const touched = !same(after.Requests ?? [], requestsFix.original.Requests ?? []) && !same(after.Requests ?? [], requestsFix.draft.Requests ?? []);
        if (touched) requestsFix = { ...requestsFix, remote: "changed" };
        else if (kind === "finding" && !same(after.Retests ?? [], requestsFix.original.Retests ?? [])) {
          const nextRetests = structuredClone(after.Retests ?? []);
          requestsFix = {
            ...requestsFix,
            original: { ...requestsFix.original, Retests: nextRetests },
            draft: { ...requestsFix.draft, Retests: structuredClone(nextRetests) },
          };
        }
      }
    } else if ((dirtyFix || dirtyReq) && !session) {
      // The record view closes with it, so its input moves to the modal.
      const picked = dirtyFix ? Object.fromEntries(FIX_FIELDS[fix.item].map((key) => [key, fix.draft[key]])) : {};
      const requests = dirtyReq ? [...requestsFix.draft.Requests] : [...(before.Requests ?? [])];
      session = recreated(kind, { ...copyOf(kind, before), ...picked, Requests: requests });
    }
    return { ...state, session, fix, requestsFix };
  }

  /**
   * A "finding" or "testCase" another client (or this one) created or
   * changed: `fields` over the listed record, keeping its links, artifacts
   * and (for findings) retests, or a new record with none.
   */
  const applyRecord = (kind, fields) =>
    patchRecord(
      kind,
      fields.ID,
      (old) => ({
        Requests: [],
        Artifacts: [],
        ...(kind === "finding" ? { Retests: [] } : {}),
        ...old,
        ...fields,
      }),
      { create: true },
    );

  const dropPending = ({ fix, requestsFix }, kind, id) => {
    if ([fix, requestsFix].some((f) => f?.kind === kind && f.id === id)) pending = null;
  };

  /** A "finding" or "testCase" deleted elsewhere leaves the lists, as Delete does. */
  function applyDeleted(kind, id) {
    const state = get(store);
    const before = recordsOf(state, kind).find((r) => sameID(r.ID, id));
    dropPending(state, kind, id);
    tombstone(kind, id);
    store.update((s) => removed(before ? followed(s, kind, id, before, null) : s, kind, id));
  }

  // Changes the record of `kind` with `id` in its list by `change(record)`,
  // or with `create` adds `change(undefined)` when it is not listed. A
  // change stamps the record, unless it is a reread's snapshot (`read`).
  const patchRecord = (kind, id, change, { create = false, read = false } = {}) =>
    store.update((state) => {
      const list = listOf(kind);
      const before = state[list].find((r) => sameID(r.ID, id));
      if (!before && !create) return state;
      if (!read) touch(kind, id);
      const after = change(before);
      const next = before ? state[list].map((r) => (r === before ? after : r)) : [after, ...state[list]];
      const moved = { ...state, [list]: next };
      return refreshFix(before ? followed(moved, kind, id, before, after) : moved);
    });

  /** A request linked to (`linked` true) or unlinked from a record elsewhere. */
  const applyLink = (kind, id, request, isLinked) => applyLinks(kind, id, [request], isLinked);

  const applyLinks = (kind, id, changed, isLinked) =>
    patchRecord(kind, id, (r) => {
      const requests = missingFrom(r.Requests ?? [], changed);
      return { ...r, Requests: isLinked ? [...requests, ...changed] : requests };
    });

  /** A finding retest created or updated here or elsewhere. Preserves Requests when omitted. */
  function applyRetest(retest) {
    if (!retest?.FindingID || !retest?.ID) return;
    patchRecord("finding", retest.FindingID, (r) => {
      const current = r.Retests ?? [];
      const existing = current.find((rt) => sameID(rt.ID, retest.ID));
      const merged = {
        ...(existing ?? {}),
        ...retest,
        Requests: retest.Requests !== undefined ? [...retest.Requests] : [...(existing?.Requests ?? [])],
      };
      const next = existing ? current.map((rt) => (rt === existing ? merged : rt)) : [...current, merged];
      return { ...r, Retests: sortRetests(next) };
    });
  }

  function removeRetestLocal(findingId, retestId) {
    touch("finding", findingId);
    const currentFinding = get(store).findings.find((f) => sameID(f.ID, findingId));
    if (!currentFinding?.Retests?.some((rt) => sameID(rt.ID, retestId))) return;
    patchRecord(
      "finding",
      findingId,
      (r) => ({ ...r, Retests: (r.Retests ?? []).filter((rt) => !sameID(rt.ID, retestId)) }),
      { read: true },
    );
  }

  /** A finding retest deleted elsewhere leaves its finding. */
  function applyRetestDeleted(findingId, retestId) {
    if (!findingId || !retestId) return;
    if (deletingRetests.has(String(retestId))) return;
    removeRetestLocal(findingId, retestId);
  }

  /** A request linked to (`isLinked` true) or unlinked from a finding retest elsewhere. */
  function applyRetestLink(findingId, retestId, requestId, isLinked) {
    if (!findingId || !retestId || !requestId) return;
    patchRecord("finding", findingId, (r) => {
      const current = r.Retests ?? [];
      if (!current.some((rt) => sameID(rt.ID, retestId))) return r;
      const next = current.map((rt) => {
        if (!sameID(rt.ID, retestId)) return rt;
        const requests = (rt.Requests ?? []).filter((x) => !sameID(x, requestId));
        return { ...rt, Requests: isLinked ? [...requests, requestId] : requests };
      });
      return { ...r, Retests: next };
    });
  }

  /** Creates a retest on `findingId` and merges it into the store in chronological order. */
  async function createRetest(findingId, fields) {
    const started = epoch;
    const action = boundAction(api.bind?.());
    try {
      const created = await action.step(() => api.createFindingRetest(findingId, fields));
      if (started !== epoch) return { ok: false, reason: "superseded" };
      applyRetest(created);
      const saved =
        get(store)
          .findings.find((f) => sameID(f.ID, findingId))
          ?.Retests?.find((rt) => sameID(rt.ID, created.ID)) ?? created;
      return { ok: true, retest: saved };
    } catch (error) {
      if (isSuperseded(error)) return { ok: false, reason: "superseded" };
      return { ok: false, error };
    }
  }

  /** Updates a retest on `findingId` (preserving its linked requests) and re-sorts chronologically. */
  async function updateRetest(findingId, retestId, fields) {
    const started = epoch;
    const action = boundAction(api.bind?.());
    try {
      const updated = await action.step(() => api.updateFindingRetest(findingId, retestId, fields));
      if (started !== epoch) return { ok: false, reason: "superseded" };
      const { Requests: _, ...retestFields } = updated;
      applyRetest(retestFields);
      const saved =
        get(store)
          .findings.find((f) => sameID(f.ID, findingId))
          ?.Retests?.find((rt) => sameID(rt.ID, retestId)) ?? updated;
      return { ok: true, retest: saved };
    } catch (error) {
      if (isSuperseded(error)) return { ok: false, reason: "superseded" };
      return { ok: false, error };
    }
  }

  /** Deletes a retest from `findingId`, suppressing duplicate self-delete event noise. */
  async function deleteRetest(findingId, retestId) {
    const started = epoch;
    const action = boundAction(api.bind?.());
    const key = String(retestId);
    deletingRetests.add(key);
    try {
      await action.step(() => api.deleteFindingRetest(findingId, retestId));
    } catch (error) {
      if (isSuperseded(error)) return { ok: false, reason: "superseded" };
      return { ok: false, error };
    } finally {
      deletingRetests.delete(key);
    }
    if (started !== epoch) return { ok: false, reason: "superseded" };
    removeRetestLocal(findingId, retestId);
    return { ok: true };
  }

  /** Links a request pair to a finding retest. */
  async function linkRetestRequest(findingId, retestId, requestId) {
    const started = epoch;
    const action = boundAction(api.bind?.());
    try {
      await action.step(() => api.linkRequestToRetest(findingId, retestId, requestId));
      if (started !== epoch) return { ok: false, reason: "superseded" };
      applyRetestLink(findingId, retestId, requestId, true);
      return { ok: true };
    } catch (error) {
      if (isSuperseded(error)) return { ok: false, reason: "superseded" };
      return { ok: false, error };
    }
  }

  /** Unlinks a request pair from a finding retest. */
  async function unlinkRetestRequest(findingId, retestId, requestId) {
    const started = epoch;
    const action = boundAction(api.bind?.());
    try {
      await action.step(() => api.unlinkRequestFromRetest(findingId, retestId, requestId));
      if (started !== epoch) return { ok: false, reason: "superseded" };
      applyRetestLink(findingId, retestId, requestId, false);
      return { ok: true };
    } catch (error) {
      if (isSuperseded(error)) return { ok: false, reason: "superseded" };
      return { ok: false, error };
    }
  }

  /** Applies a full next-request-IDs set to a finding retest via minimal link/unlink calls. */
  async function saveRetestRequests(findingId, retestId, nextRequestIds) {
    const started = epoch;
    const currentFinding = get(store).findings.find((f) => sameID(f.ID, findingId));
    const currentRetest = currentFinding?.Retests?.find((rt) => sameID(rt.ID, retestId));
    if (!currentRetest) return { ok: false, reason: "gone" };
    const current = currentRetest.Requests ?? [];
    const next = [...(nextRequestIds ?? [])];
    const action = boundAction(api.bind?.());
    try {
      for (const requestId of missingFrom(next, current)) {
        await action.step(() => api.linkRequestToRetest(findingId, retestId, requestId));
        if (started !== epoch) return { ok: false, reason: "superseded" };
        applyRetestLink(findingId, retestId, requestId, true);
      }
      for (const requestId of missingFrom(current, next)) {
        await action.step(() => api.unlinkRequestFromRetest(findingId, retestId, requestId));
        if (started !== epoch) return { ok: false, reason: "superseded" };
        applyRetestLink(findingId, retestId, requestId, false);
      }
      return { ok: true };
    } catch (error) {
      if (isSuperseded(error)) return { ok: false, reason: "superseded" };
      return { ok: false, error };
    }
  }

  // The records a bulk change touched, read again once the burst settles:
  // "kind id" -> [kind, id].
  const stale = new Map();
  let staleTimer = null;

  function markStale(kind, id) {
    stale.set(`${kind} ${id}`, [kind, id]);
    timers.clearTimeout(staleTimer);
    staleTimer = timers.setTimeout(readStale, TRAFFIC_SETTLE_MS);
  }

  const STALE_CONCURRENCY = 4;
  // The workers of readStale still reading.
  let staleReaders = 0;

  function readStale() {
    timers.clearTimeout(staleTimer);
    staleTimer = null;
    const records = [...stale.values()];
    stale.clear();
    if (!records.length) return;
    let next = 0;
    const workers = Math.min(STALE_CONCURRENCY, records.length);
    for (let w = 0; w < workers; w++) {
      staleReaders++;
      (async () => {
        while (next < records.length) {
          const [kind, id] = records[next++];
          try {
            await reread(kind, id, (record) => patchRecord(kind, id, () => record, { create: true, read: true }));
          } catch (err) {
            console.error(`Rereading ${kind} ${id} failed:`, err);
          }
        }
        staleReaders--;
      })();
    }
  }

  /**
   * A bulk change to traffic (traffic.changed), from any client. A link or
   * unlink rereads its finding or test case. A delete drops the selection's
   * ids from the records' links, or, for a query, rereads every linked
   * record. The reads follow through `followed`, so an open edit keeps its
   * input.
   */
  function applyTrafficChanged({ change, selection, target } = {}) {
    if (change === "link" || change === "unlink") {
      const kind = TARGET_KINDS[target?.kind];
      if (kind) markStale(kind, target.id);
      return;
    }
    if (change !== "delete") return;
    const idSet = Array.isArray(selection?.ids) ? new Set(selection.ids.map(String)) : null;
    if (!idSet) {
      const current = get(store);
      for (const kind of ["finding", "testCase"])
        for (const r of recordsOf(current, kind)) {
          if ((r.Requests ?? []).length || (r.Retests ?? []).some((rt) => (rt.Requests ?? []).length))
            markStale(kind, r.ID);
        }
      return;
    }
    if (idSet.size === 0) return;
    // Batch all affected records into a single store update with O(1) Set lookups.
    store.update((state) => {
      let nextState = state;
      for (const kind of ["finding", "testCase"]) {
        const listKey = listOf(kind);
        const list = nextState[listKey];
        let nextList = null;
        const updates = [];
        for (let i = 0; i < list.length; i++) {
          const r = list[i];
          const requests = r.Requests;
          const hasReq = Boolean(requests?.length && requests.some((x) => idSet.has(String(x))));
          const retests = r.Retests;
          const hasRetestReq = Boolean(
            retests?.length && retests.some((rt) => rt.Requests?.length && rt.Requests.some((x) => idSet.has(String(x)))),
          );
          if (!hasReq && !hasRetestReq) continue;
          if (!nextList) nextList = list.slice();
          touch(kind, r.ID);
          const after = {
            ...r,
            ...(hasReq ? { Requests: requests.filter((x) => !idSet.has(String(x))) } : {}),
            ...(hasRetestReq
              ? {
                  Retests: retests.map((rt) =>
                    rt.Requests?.length && rt.Requests.some((x) => idSet.has(String(x)))
                      ? { ...rt, Requests: rt.Requests.filter((x) => !idSet.has(String(x))) }
                      : rt,
                  ),
                }
              : {}),
          };
          nextList[i] = after;
          updates.push([r, after]);
        }
        if (nextList) {
          nextState = { ...nextState, [listKey]: nextList };
          for (let i = 0; i < updates.length; i++) {
            const [before, after] = updates[i];
            nextState = followed(nextState, kind, before.ID, before, after);
          }
        }
      }
      return nextState === state ? state : refreshFix(nextState);
    });
  }

  /**
   * Waits for this app's own bulk `call` ("link", "unlink" or "delete" of
   * `selection`; `target` as { Kind, ID }) and resolves to its count, with
   * the links it changed right without waiting for the call's
   * traffic.changed. Listed ids change in place, and the one read that
   * follows a burst is shared with that event. After a query, whose pairs
   * aren't known here, the target is read at once, or both lists after a
   * delete. A launchpad target changes nothing here.
   */
  async function applyOwnChange(call, change, selection, target) {
    const started = epoch;
    const count = await call;
    if (started !== epoch) return count;
    if (change === "delete") {
      if (selection.ids) applyTrafficChanged({ change, selection });
      else populate().catch((err) => console.error("Rereading links failed:", err));
      return count;
    }
    const kind = TARGET_KINDS[target.Kind];
    if (!kind) return count;
    if (selection.ids) applyLinks(kind, target.ID, selection.ids.map(String), change === "link");
    markStale(kind, target.ID);
    if (!selection.ids && !staleReaders) readStale();
    return count;
  }

  /** An artifact uploaded elsewhere joins its finding or test case. */
  function applyArtifact(artifact) {
    const [kind, owner] = artifact.FindingID ? ["finding", artifact.FindingID] : ["testCase", artifact.TestCaseID];
    patchRecord(kind, owner, (r) => {
      const others = (r.Artifacts ?? []).filter((a) => a.ID !== artifact.ID);
      return { ...r, Artifacts: [...others, artifact] };
    });
  }

  /** An artifact deleted elsewhere leaves whichever record held it. */
  function applyArtifactRemoved(id) {
    artifactCache.delete(String(id));
    for (const kind of ["finding", "testCase"])
      for (const r of recordsOf(get(store), kind))
        if ((r.Artifacts ?? []).some((a) => a.ID === id))
          patchRecord(kind, r.ID, (rec) => ({ ...rec, Artifacts: rec.Artifacts.filter((a) => a.ID !== id) }));
  }

  const BINDINGS = {
    finding: {
      create: (draft) => api.createDraftFinding(draft.Requests, draft.TestCaseID ?? null),
      save: (record) => api.saveFinding(record),
      link: (id, request) => api.linkRequestToFinding(id, request),
      unlink: (id, request) => api.unlinkRequestFromFinding(id, request),
      upload: (id, file) => api.saveArtifactToFinding(id, file),
      deleteArtifact: (id) => api.deleteArtifact(id),
      delete: (id) => api.deleteFinding(id),
    },
    testCase: {
      create: (draft) => api.createDraftTestCase(draft.Requests),
      save: (record) => api.saveTestCase(record),
      link: (id, request) => api.linkRequestToTestCase(id, request),
      unlink: (id, request) => api.unlinkRequestFromTestCase(id, request),
      upload: (id, file) => api.saveArtifactToTestCase(id, file),
      deleteArtifact: (id) => api.deleteArtifact(id),
      delete: (id) => api.deleteTestCase(id),
    },
  };

  /**
   * Deletes the "finding" or "testCase" with `id`. On success it leaves the
   * list, its fix is dropped and, when open, the Logbook goes back to the
   * list: { ok: true }. A failed call changes nothing: { ok: false, error }.
   */
  async function deleteRecord(kind, id) {
    deleting.add(id);
    try {
      await BINDINGS[kind].delete(id);
    } catch (error) {
      return { ok: false, error };
    } finally {
      deleting.delete(id);
    }
    dropPending(get(store), kind, id);
    tombstone(kind, id);
    store.update((state) => removed(state, kind, id));
    return { ok: true };
  }

  /**
   * Writes the draft through the api, in order. A new record:
   * create (with its requests and test case), save the fields, upload the
   * artifacts. A record: save the fields, link and unlink each changed
   * request, upload and delete each changed artifact. Resolves to
   * { ok: true, kind, id, created, done } and closes the session, done true
   * when the save made the record Done; { ok: false,
   * reason: "title" } with an empty title, making no calls; or { ok: false,
   * error } when a call fails, keeping the session with what is still
   * unsaved, so Save again carries on from there.
   */
  const save = () => saveIn("session");
  let saveSeq = 0;

  async function saveIn(slot, { onClosed } = {}) {
    const session = get(store)[slot];
    if (!session || session.saving) return { ok: false, reason: "busy" };
    if (!session.draft.Title?.trim()) return { ok: false, reason: "title" };
    const { kind } = session;
    const calls = BINDINGS[kind];
    const saveId = ++saveSeq;
    let { original, draft } = session;
    const patchMine = (patch) =>
      store.update((state) => (state[slot]?.saveId === saveId ? { ...state, [slot]: { ...state[slot], ...patch } } : state));
    // Each call that succeeds moves the original on, so the session's
    // changes are always what is still unsaved.
    const advance = (patch, draftPatch = {}) => {
      original = { ...original, ...patch };
      draft = { ...draft, ...draftPatch };
      patchMine({ original, draft });
    };
    patchIn(slot, { saving: true, saveId, error: null, confirming: false });
    // Every call goes to the connection the save began on (boundAction.js).
    const action = boundAction(api.bind?.());
    try {
      if (!original.ID) {
        const created = await action.step(() => calls.create(draft));
        const placed = { ID: created.ID, CreatedAt: created.CreatedAt };
        advance({ ...placed, Requests: [...draft.Requests], TestCaseID: draft.TestCaseID }, placed);
      }
      if (FIELDS[kind].some(([key]) => !same(original[key], draft[key]))) {
        const { Requests, Artifacts, Retests, ...fields } = draft;
        await action.step(() => calls.save({ ...fields, Requests: original.Requests, Artifacts: undefined }));
        // Every field went, the score with the vector among them.
        advance(fields);
      }
      for (const request of missingFrom(draft.Requests, original.Requests)) {
        await action.step(() => calls.link(original.ID, request));
        advance({ Requests: [...original.Requests, request] });
      }
      for (const request of missingFrom(original.Requests, draft.Requests)) {
        await action.step(() => calls.unlink(original.ID, request));
        advance({ Requests: original.Requests.filter((r) => r !== request) });
      }
      for (const staged of draft.Artifacts.filter((a) => a.File)) {
        const uploaded = await action.step(() => calls.upload(original.ID, staged.File));
        advance(
          { Artifacts: [...original.Artifacts, uploaded] },
          { Artifacts: draft.Artifacts.map((a) => (a.ID === staged.ID ? uploaded : a)) },
        );
      }
      for (const id of missingFrom(artifactIds(original), artifactIds(draft))) {
        await action.step(() => calls.deleteArtifact(id));
        artifactCache.delete(String(id));
        advance({ Artifacts: original.Artifacts.filter((a) => a.ID !== id) });
      }
    } catch (error) {
      // A connection switch stopped the save: nothing to report.
      if (isSuperseded(error)) {
        patchMine({ saving: false });
        return { ok: false, reason: "superseded" };
      }
      patchMine({ saving: false, error });
      return { ok: false, error };
    }
    const liveFinding =
      kind === "finding"
        ? get(store).findings.find((r) => sameID(r.ID, original.ID))
        : null;
    const savedRecord =
      kind === "finding" && liveFinding
        ? { ...original, Retests: liveFinding.Retests ?? [] }
        : original;
    keep(kind, savedRecord);
    let closed = false;
    store.update((state) => {
      if (state[slot]?.saveId !== saveId) return state;
      closed = true;
      return { ...state, [slot]: null };
    });
    if (closed) onClosed?.();
    const done = completenessOf(kind, original).status === "done" && completenessOf(kind, session.original).status !== "done";
    return { ok: true, kind, id: original.ID, created: session.isNew, done };
  }

  // Inline fixes: one item of the open record, staged in the "fix" slot.

  /**
   * Opens a fix on the open record's `item` and focuses it, as Add or
   * edit do. "Requests" opens in its own `requestsFix` slot so it never
   * closes an open field or chip fix above Evidence. Asks first while a
   * fix on another field or chip item has unsaved input.
   */
  function startFix(item) {
    const state = get(store);
    if (!state.open) return false;
    const record = recordsOf(state, state.open.kind).find((r) => r.ID === state.open.id);
    if (!record) return false;
    if (item === "Requests") {
      if (state.requestsFix) {
        patchIn("requestsFix", { focus: true, auto: false, seq: ++fixSeq });
        return true;
      }
      store.update((s) => ({ ...s, requestsFix: fixOf(state.open.kind, record, "Requests", { focus: true }) }));
      return true;
    }
    if (state.fix?.item === item) {
      patchIn("fix", { focus: true, auto: false, seq: ++fixSeq });
      return true;
    }
    return guardedSlots(["fix"], () =>
      store.update((s) => ({ ...s, fix: fixOf(state.open.kind, record, item, { focus: true }) })),
    );
  }

  /** Changes the fix's fields; a CVSS score sets the severity as in the modal. */
  const updateFix = (patch) => patchDraft("fix", patch);

  /** Stages a link to the request with `id` on the requests fix. */
  const linkFixRequest = (id) => linkIn("requestsFix", id);

  /** Stages unlinking the request with `id` on the requests fix. */
  const unlinkFixRequest = (id) => unlinkIn("requestsFix", id);

  /** Cancel: drops the field/chip fix (or requests fix if none) with no calls. */
  function cancelFix() {
    pending = null;
    store.update((state) => (state.fix ? { ...state, fix: null } : { ...state, requestsFix: null }));
  }

  /** Drops only the Link requests popover fix with no calls. */
  function cancelRequestsFix() {
    if (pending?.slots?.every((s) => s === "requestsFix")) pending = null;
    store.update((state) => ({ ...state, requestsFix: null }));
  }

  /** Closes the Link requests popover immediately if clean, or asks if dirty. */
  const closeRequestsFix = () => guardedSlots(["requestsFix"], () => cancelRequestsFix());

  /** Keep editing: the move away waiting on a fix is dropped. */
  function keepFix() {
    pending = null;
    // A fresh filters object puts the search box back to the search in use.
    store.update((state) => ({
      ...state,
      filters: { ...state.filters },
      fix: state.fix && { ...state.fix, leaving: false },
      requestsFix: state.requestsFix && { ...state.requestsFix, leaving: false },
    }));
  }

  /** Discard: drops the fix(es) waiting on the leave prompt, then runs the move. */
  function discardFix() {
    const held = pending;
    pending = null;
    const slots = held?.slots ?? ["fix", "requestsFix"];
    store.update((state) => {
      const next = { ...state };
      for (const slot of slots) next[slot] = null;
      return next;
    });
    held?.move?.();
  }

  async function saveFixSlot(slot) {
    const state = get(store);
    const fix = state[slot];
    if (!fix || fix.saving) return { ok: false, reason: "busy" };
    const record = recordsOf(state, fix.kind).find((r) => r.ID === fix.id);
    if (!record) {
      if (slot === "requestsFix") cancelRequestsFix();
      else cancelFix();
      return { ok: false, reason: "gone" };
    }
    const wasDone = completenessOf(fix.kind, record).status === "done";
    const original = copyOf(fix.kind, record);
    const draft = { ...structuredClone(original), ...Object.fromEntries(FIX_FIELDS[fix.item].map((key) => [key, fix.draft[key]])) };
    const added = missingFrom(fix.draft.Requests, fix.original.Requests);
    const removedReqs = missingFrom(fix.original.Requests, fix.draft.Requests);
    draft.Requests = [...original.Requests.filter((r) => !removedReqs.includes(r)), ...missingFrom(added, original.Requests)];
    patchIn(slot, { original, draft, leaving: false });
    if (pending?.slots?.includes(slot)) pending = null;
    let closed = false;
    const result = await saveIn(slot, { onClosed: () => (closed = true) });
    if (!result.ok) return result;
    const afterState = get(store);
    const saved = recordsOf(afterState, fix.kind).find((r) => r.ID === fix.id);
    const done = !!saved && completenessOf(fix.kind, saved).status === "done";
    const stillOpen = afterState.open?.kind === fix.kind && afterState.open?.id === fix.id;
    // Saving a field/chip fix advances to the next missing required item.
    // Saving the requests popover closes it cleanly without disturbing any
    // open fix above Evidence or unexpectedly popping a chip/text fix open.
    if (slot === "fix" && closed && saved && stillOpen && !afterState.fix) {
      const next = firstMissingOf(fix.kind, saved);
      if (next === "Requests") {
        if (!afterState.requestsFix)
          store.update((s) => ({ ...s, requestsFix: fixOf(fix.kind, saved, "Requests", { focus: true, auto: true }) }));
      } else if (next) {
        store.update((s) => ({ ...s, fix: fixOf(fix.kind, saved, next, { focus: true, auto: true }) }));
      }
    }
    return { ...result, done: done && !wasDone };
  }

  /**
   * Saves the field/chip fix (or requests fix when only it is open), with
   * only its item's changes laid over the record as it is now.
   */
  const saveFix = () => saveFixSlot(get(store).fix ? "fix" : "requestsFix");

  /** Saves the Link requests popover fix without disturbing `fix`. */
  const saveRequestsFix = () => saveFixSlot("requestsFix");

  return {
    subscribe: store.subscribe,
    save,
    discard,
    requestClose,
    keepEditing,
    startNew,
    edit,
    updateDraft,
    linkRequest,
    unlinkRequest,
    addArtifacts,
    removeArtifact,
    restoreArtifact,
    startFix,
    updateFix,
    linkFixRequest,
    unlinkFixRequest,
    saveFix,
    saveRequestsFix,
    cancelFix,
    cancelRequestsFix,
    closeRequestsFix,
    keepFix,
    discardFix,
    // Runs a move away from the open record, such as Edit, unless an
    // inline fix has unsaved input; then the fix asks first. Returns
    // whether it ran.
    guard: guarded,
    deleteRecord,
    // Evidence reads: a linked pair in full, a record's linked pairs as
    // traffic rows (the evidence list), an artifact with its bytes
    // (Data), and saving an artifact through the native Save dialog (false
    // when cancelled).
    readPair: (id, parts) => api.getPair(id, parts),
    listLinkedRows: (kind, id, limit) => api.listLinkedRows(kind, id, limit),
    readArtifact,
    downloadArtifact: (id) => api.downloadArtifact(id),
    // Report export: the template names, restoring the default template,
    // and rendering a report and saving it (false when cancelled).
    listTemplates: () => api.listTemplates(),
    restoreDefaultTemplate: () => api.restoreDefaultTemplate(),
    exportReport: (template, metadata) => api.exportReport(template, metadata),
    linkNow,
    unlinkNow,
    createRetest,
    updateRetest,
    deleteRetest,
    linkRetestRequest,
    unlinkRetestRequest,
    saveRetestRequests,
    applyRecord,
    applyDeleted,
    applyLink,
    applyRetest,
    applyRetestDeleted,
    applyRetestLink,
    applyArtifact,
    applyArtifactRemoved,
    applyTrafficChanged,
    applyOwnChange,
    reload,
    resync,
    populate,
    clear,
    setQuery,
    setStatus,
    setKind,
    setSeverities,
    setCategories,
    setTags,
    clearFilters,
    setGrouping,
    open,
    openLinked,
    back,
    close,
    openNext,
    openPrevious,
  };
}
