import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import {
  RETEST_STATUSES,
  anyStatusOf,
  completenessOf,
  createLogbookStore,
  filteredOf,
  groupsOf,
  latestRetestOf,
  linkedOf,
  nextOf,
  previousOf,
  openRecordOf,
  reportOf,
  severityCountsOf,
  sortRetests,
  testCaseCountsOf,
} from "./createLogbookStore.js";
import { fakeLogbookApi, retest as makeRetest } from "./logbookFixtures.js";

// A finding as ListFindings returns it, complete unless overridden.
const finding = (id, fields = {}) => ({
  ID: id,
  Title: `Finding ${id}`,
  Severity: "Medium",
  CVSSScore: 5,
  CVSSVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:N",
  WriteUp: "What happened",
  TreatmentPlan: "Fix it",
  Requests: ["r1"],
  TestCaseID: null,
  Artifacts: [],
  ...fields,
});

// A test case as ListTestCases returns it, complete unless overridden.
const testCase = (id, fields = {}) => ({
  ID: id,
  Title: `Test case ${id}`,
  Description: "",
  Category: "",
  Tags: [],
  Note: "Checked",
  Requests: [],
  Artifacts: [],
  ...fields,
});

// The Logbook's bindings over in-memory findings and test cases.
function fakeApi({ findings = [], testCases = [] } = {}) {
  const calls = [];
  const api = {
    calls,
    findings,
    testCases,
    listFindings: async () => {
      calls.push(["listFindings"]);
      return api.findings.map((f) => ({ ...f }));
    },
    listTestCases: async () => {
      calls.push(["listTestCases"]);
      return api.testCases.map((t) => ({ ...t }));
    },
  };
  return api;
}

async function loaded(records) {
  const api = fakeApi(records);
  const store = createLogbookStore(api);
  await store.populate();
  return { api, store };
}

test("clear forgets the project's records, filters and open record", async () => {
  const { store } = await loaded({ findings: [finding("f1")], testCases: [testCase("t1")] });
  store.setGrouping("testCases", "tag");
  store.setSeverities(["Medium"]);
  store.open("finding", "f1");
  store.clear();
  const state = get(store);
  assert.deepEqual(filteredOf(state), { findings: [], testCases: [] });
  assert.equal(state.filters.kind, "all");
  assert.deepEqual(state.filters.severities, []);
  assert.equal(openRecordOf(state), null);
});

test("a list still on its way when the project closes is ignored", async () => {
  const api = fakeApi({ findings: [finding("old")] });
  let reply;
  api.listFindings = () => new Promise((resolve) => (reply = resolve));
  const store = createLogbookStore(api);
  const populating = store.populate();
  store.clear();
  reply([finding("old")]);
  await populating;
  assert.deepEqual(get(store).findings, []);
});

test("a finding with every required item is Done, whatever its test case", () => {
  const c = completenessOf("finding", finding("f1"));
  assert.equal(c.status, "done");
  assert.equal(c.notStarted, false);
  assert.deepEqual([c.done, c.total], [4, 4]);
  assert.deepEqual(
    c.items.map(({ key, required, done }) => [key, required, done]),
    [
      ["WriteUp", true, true],
      ["CVSSVector", true, true],
      ["TreatmentPlan", true, true],
      ["Requests", true, true],
      ["TestCaseID", false, false],
    ],
  );
});

test("a finding missing a required item is In progress", () => {
  for (const missing of [
    { CVSSVector: "" },
    { TreatmentPlan: "  " },
    { Requests: [] },
    { Requests: null },
  ]) {
    const c = completenessOf("finding", finding("f1", missing));
    assert.equal(c.status, "progress", JSON.stringify(missing));
    assert.equal(c.notStarted, false);
    assert.deepEqual([c.done, c.total], [3, 4]);
  }
});

test("a finding with no writeup is Not started within In progress", () => {
  const c = completenessOf("finding", finding("f1", { WriteUp: " " }));
  assert.equal(c.status, "progress");
  assert.equal(c.notStarted, true);
  assert.deepEqual([c.done, c.total], [3, 4]);
});

test("a test case is Done with a note, whatever its category and requests", () => {
  const c = completenessOf("testCase", testCase("t1"));
  assert.equal(c.status, "done");
  assert.deepEqual([c.done, c.total], [1, 1]);
  assert.deepEqual(
    c.items.map(({ key, required, done }) => [key, required, done]),
    [
      ["Note", true, true],
      ["Category", false, false],
      ["Requests", false, false],
    ],
  );
});

test("a test case with no note is Not started", () => {
  const c = completenessOf("testCase", testCase("t1", { Note: "", Category: "Auth", Requests: ["r1"] }));
  assert.equal(c.status, "progress");
  assert.equal(c.notStarted, true);
  assert.deepEqual([c.done, c.total], [0, 1]);
});

// The ids the Logbook lists, findings then test cases.
const listed = (store) => {
  const { findings, testCases } = filteredOf(get(store));
  return [...findings.map((f) => f.ID), ...testCases.map((t) => t.ID)];
};

test("findings list by severity, then CVSS score; test cases by title", async () => {
  const { store } = await loaded({
    findings: [
      finding("low", { Severity: "Low", CVSSScore: 3.1 }),
      finding("high-7", { Severity: "High", CVSSScore: 7.1 }),
      finding("crit", { Severity: "Critical", CVSSScore: 9.8 }),
      finding("high-8", { Severity: "High", CVSSScore: 8.2 }),
      finding("info", { Severity: "Informational", CVSSScore: 0 }),
    ],
    testCases: [testCase("t-b", { Title: "Beta" }), testCase("t-a", { Title: "alpha" })],
  });
  assert.deepEqual(listed(store), ["crit", "high-8", "high-7", "low", "info", "t-a", "t-b"]);
});

test("search matches a finding's title, severity, writeup and treatment plan", async () => {
  const { store } = await loaded({
    findings: [
      finding("title", { Title: "Stored XSS" }),
      finding("severity", { Severity: "Critical" }),
      finding("writeup", { WriteUp: "an xss in search" }),
      finding("plan", { TreatmentPlan: "Encode for XSS contexts" }),
      finding("other"),
    ],
  });
  store.setQuery("  xss ");
  assert.deepEqual(listed(store).sort(), ["plan", "title", "writeup"]);
  store.setQuery("CRITICAL");
  assert.deepEqual(listed(store), ["severity"]);
});

test("search matches a test case's title, description, category, tags and note", async () => {
  const { store } = await loaded({
    testCases: [
      testCase("title", { Title: "Session expiry" }),
      testCase("description", { Description: "Check the session cookie" }),
      testCase("category", { Category: "Session management" }),
      testCase("tag", { Tags: ["auth", "session"] }),
      testCase("note", { Note: "Session survives logout" }),
      testCase("other", { Tags: null }),
    ],
  });
  store.setQuery("session");
  assert.deepEqual(listed(store).sort(), ["category", "description", "note", "tag", "title"]);
});

test("the status filter lists Done or In progress records; the any-status list keeps both", async () => {
  const { store } = await loaded({
    findings: [finding("f-done"), finding("f-open", { TreatmentPlan: "" })],
    testCases: [testCase("t-done"), testCase("t-open", { Note: "" })],
  });
  store.setStatus("progress");
  assert.deepEqual(listed(store), ["f-open", "t-open"]);
  store.setStatus("done");
  assert.deepEqual(listed(store), ["f-done", "t-done"]);
  const any = anyStatusOf(get(store));
  assert.deepEqual(
    [...any.findings, ...any.testCases].map((r) => r.ID),
    ["f-done", "f-open", "t-done", "t-open"],
  );
  store.setStatus("all");
  assert.deepEqual(listed(store), ["f-done", "f-open", "t-done", "t-open"]);
});

test("the any-status list follows the other filters", async () => {
  const { store } = await loaded({
    findings: [finding("xss", { Title: "XSS" }), finding("sqli", { Title: "SQLi", WriteUp: "" })],
  });
  store.setStatus("done");
  store.setQuery("sqli");
  assert.deepEqual(listed(store), []);
  assert.deepEqual(anyStatusOf(get(store)).findings.map((f) => f.ID), ["sqli"]);
});

// What the toolbar shows: the kind, whether it was picked by hand, and the
// severity, category and tag filters.
const toolbar = (store) => {
  const { kind, manualKind, severities, categories, tags } = get(store).filters;
  return { kind, manualKind, severities, categories, tags };
};

const mixed = {
  findings: [
    finding("f-high", { Severity: "High", CVSSScore: 8 }),
    finding("f-low", { Severity: "Low", CVSSScore: 2 }),
  ],
  testCases: [
    testCase("t-auth", { Title: "A", Category: "Auth", Tags: ["login"] }),
    testCase("t-none", { Title: "B", Category: "", Tags: [] }),
  ],
};

test("picking a severity narrows to findings and clears category and tag filters", async () => {
  const { store } = await loaded(mixed);
  store.setCategories(["Auth"]);
  store.setTags(["login"]);
  store.setSeverities(["High"]);
  assert.deepEqual(toolbar(store), {
    kind: "findings",
    manualKind: false,
    severities: ["High"],
    categories: [],
    tags: [],
  });
  assert.deepEqual(listed(store), ["f-high"]);
});

test("picking a category or tag narrows to test cases and clears the severity filter", async () => {
  const { store } = await loaded(mixed);
  store.setSeverities(["High"]);
  store.setCategories(["Uncategorized"]);
  assert.deepEqual(toolbar(store), {
    kind: "testCases",
    manualKind: false,
    severities: [],
    categories: ["Uncategorized"],
    tags: [],
  });
  assert.deepEqual(listed(store), ["t-none"]);

  store.setCategories([]);
  store.setSeverities(["Low"]);
  store.setTags(["login"]);
  assert.deepEqual(toolbar(store).severities, []);
  assert.equal(toolbar(store).kind, "testCases");
  assert.deepEqual(listed(store), ["t-auth"]);
});

test("clearing those filters brings back both kinds", async () => {
  const { store } = await loaded(mixed);
  store.setSeverities(["High"]);
  store.setSeverities([]);
  assert.equal(toolbar(store).kind, "all");
  store.setTags(["login"]);
  store.setCategories(["Auth"]);
  store.setTags([]);
  assert.equal(toolbar(store).kind, "testCases", "a category still applies");
  store.setCategories([]);
  assert.equal(toolbar(store).kind, "all");
  assert.deepEqual(listed(store), ["f-high", "f-low", "t-auth", "t-none"]);
});

test("clearing those filters keeps a kind chosen by hand", async () => {
  const { store } = await loaded(mixed);
  store.setKind("findings");
  store.setSeverities(["Low"]);
  store.setSeverities([]);
  assert.deepEqual(toolbar(store), {
    kind: "findings",
    manualKind: true,
    severities: [],
    categories: [],
    tags: [],
  });
  assert.deepEqual(listed(store), ["f-high", "f-low"]);
});

test("choosing a kind drops the filters that don't apply to it", async () => {
  const { store } = await loaded(mixed);
  store.setSeverities(["High"]);
  store.setKind("testCases");
  assert.deepEqual(toolbar(store), {
    kind: "testCases",
    manualKind: true,
    severities: [],
    categories: [],
    tags: [],
  });
  store.setTags(["login"]);
  store.setKind("findings");
  assert.deepEqual(toolbar(store).tags, []);
  store.setKind("all");
  assert.equal(toolbar(store).manualKind, false);
  assert.deepEqual(listed(store), ["f-high", "f-low", "t-auth", "t-none"]);
});

test("unpressing the kind clears the filters that only one kind has", async () => {
  const { store } = await loaded(mixed);
  store.setSeverities(["High"]);
  store.setKind("all");
  assert.deepEqual(toolbar(store), { kind: "all", manualKind: false, severities: [], categories: [], tags: [] });
  assert.deepEqual(listed(store), ["f-high", "f-low", "t-auth", "t-none"]);
  store.setCategories(["Auth"]);
  store.setTags(["login"]);
  store.setKind("all");
  assert.deepEqual(toolbar(store), { kind: "all", manualKind: false, severities: [], categories: [], tags: [] });
  assert.deepEqual(listed(store), ["f-high", "f-low", "t-auth", "t-none"]);
});

test("clearing every filter brings back the whole Logbook", async () => {
  const { store } = await loaded(mixed);
  store.setKind("findings");
  store.setSeverities(["High"]);
  store.setQuery("finding");
  store.setStatus("progress");
  store.clearFilters();
  assert.deepEqual(toolbar(store), {
    kind: "all",
    manualKind: false,
    severities: [],
    categories: [],
    tags: [],
  });
  assert.equal(get(store).filters.q, "");
  assert.equal(get(store).filters.status, "all");
  assert.deepEqual(listed(store), ["f-high", "f-low", "t-auth", "t-none"]);
});

// Each group as [title, ids].
const grouped = (groups) => groups.map((group) => [group.title, group.items.map((r) => r.ID)]);

test("findings group by severity, most severe first, or not at all", async () => {
  const { store } = await loaded({
    findings: [
      finding("low", { Severity: "Low", CVSSScore: 2 }),
      finding("crit", { Severity: "Critical", CVSSScore: 9.1 }),
      finding("low-3", { Severity: "Low", CVSSScore: 3.5 }),
    ],
  });
  assert.deepEqual(grouped(groupsOf(get(store)).findings), [
    ["Critical", ["crit"]],
    ["Low", ["low-3", "low"]],
  ]);
  store.setGrouping("findings", "none");
  assert.deepEqual(grouped(groupsOf(get(store)).findings), [[null, ["crit", "low-3", "low"]]]);
});

test("every finding has a group: those without a known severity come last", async () => {
  const { store } = await loaded({
    findings: [
      finding("blank", { Severity: "", CVSSScore: 9.8 }),
      finding("null", { Severity: null, CVSSScore: 0 }),
      finding("odd", { Severity: "Moderate", CVSSScore: 0 }),
      finding("info", { Severity: "Informational", CVSSScore: 0 }),
    ],
  });
  const groups = groupsOf(get(store)).findings;
  assert.deepEqual(grouped(groups), [
    ["Informational", ["info"]],
    ["No severity", ["blank", "null", "odd"]],
  ]);
  assert.equal(groups.at(-1).key, "#none");
});

test("test cases group by category, by tag, or not at all", async () => {
  const { store } = await loaded({
    testCases: [
      testCase("login", { Title: "Login", Category: "Auth", Tags: ["web", "api"] }),
      testCase("csp", { Title: "CSP", Category: "", Tags: ["web"] }),
      testCase("idor", { Title: "IDOR", Category: "Access", Tags: null }),
    ],
  });
  assert.deepEqual(grouped(groupsOf(get(store)).testCases), [
    ["Access", ["idor"]],
    ["Auth", ["login"]],
    ["Uncategorized", ["csp"]],
  ]);
  store.setGrouping("testCases", "tag");
  assert.deepEqual(grouped(groupsOf(get(store)).testCases), [
    ["api", ["login"]],
    ["web", ["csp", "login"]],
    ["No tags", ["idor"]],
  ]);
  store.setGrouping("testCases", "none");
  assert.deepEqual(grouped(groupsOf(get(store)).testCases), [[null, ["csp", "idor", "login"]]]);
});

test("groups hold only the records the filters list", async () => {
  const { store } = await loaded(mixed);
  store.setSeverities(["Low"]);
  assert.deepEqual(groupsOf(get(store)), { findings: [{ key: "Low", title: "Low", items: [get(store).findings[1]] }], testCases: [] });
});

// The open record as [kind, id], or null.
const opened = (store) => {
  const open = openRecordOf(get(store));
  return open && [open.kind, open.record.ID];
};
const next = (store) => {
  const target = nextOf(get(store));
  return target && [target.kind, target.record.ID];
};
const previous = (store) => {
  const target = previousOf(get(store));
  return target && [target.kind, target.record.ID];
};

test("opening a record shows it; closing goes back to the list", async () => {
  const { store } = await loaded(mixed);
  assert.equal(opened(store), null);
  store.open("testCase", "t-auth");
  assert.deepEqual(opened(store), ["testCase", "t-auth"]);
  store.close();
  assert.equal(opened(store), null);
});

test("a record opened at an item keeps that item until another record opens", async () => {
  const { store } = await loaded(mixed);
  store.open("testCase", "t-auth", "Note");
  assert.equal(openRecordOf(get(store)).focus, "Note");
  store.open("finding", "f-high");
  assert.equal(openRecordOf(get(store)).focus, null);
  store.open("testCase", "t-auth", "Note");
  store.open("testCase", "t-auth");
  assert.equal(openRecordOf(get(store)).focus, null, "opening it again plainly");
});

test("an open record that leaves the Logbook is no longer open", async () => {
  const { api, store } = await loaded(mixed);
  store.open("finding", "f-low");
  api.findings = api.findings.filter((f) => f.ID !== "f-low");
  await store.populate();
  assert.equal(opened(store), null);
});

test("any filter change closes the open record", async () => {
  const { store } = await loaded(mixed);
  const changes = [
    () => store.setQuery("a"),
    () => store.setStatus("done"),
    () => store.setKind("findings"),
    () => store.setSeverities(["High"]),
    () => store.setCategories(["Auth"]),
    () => store.setTags(["login"]),
    () => store.clearFilters(),
  ];
  for (const change of changes) {
    store.open("finding", "f-high");
    change();
    assert.equal(opened(store), null, change.toString());
  }
});

test("changing the grouping keeps the open record", async () => {
  const { store } = await loaded(mixed);
  store.open("finding", "f-high");
  store.setGrouping("findings", "none");
  assert.deepEqual(opened(store), ["finding", "f-high"]);
});

test("Next goes through the listed findings, then the test cases, skipping Done ones", async () => {
  const { store } = await loaded({
    findings: [
      finding("f1", { Severity: "High", WriteUp: "" }),
      finding("f2", { Severity: "Medium" }),
      finding("f3", { Severity: "Low", Requests: [] }),
    ],
    testCases: [testCase("t1", { Title: "A" }), testCase("t2", { Title: "B", Note: "" })],
  });
  store.open("finding", "f1");
  assert.deepEqual(next(store), ["finding", "f3"]);
  store.open("finding", "f3");
  assert.deepEqual(next(store), ["testCase", "t2"]);
});

test("with a status filter, Next goes through that list, Done records too", async () => {
  const { store } = await loaded({
    findings: [finding("f1", { Severity: "High" }), finding("f2", { Severity: "Low" })],
  });
  store.setStatus("done");
  store.open("finding", "f1");
  assert.deepEqual(next(store), ["finding", "f2"]);
});

test("Next returns nothing when no other record is left to review", async () => {
  const { store } = await loaded({
    findings: [finding("f1", { WriteUp: "" }), finding("f2")],
  });
  assert.equal(next(store), null, "nothing open");
  store.open("finding", "f1");
  assert.equal(next(store), null, "only Done records after it");
  store.setStatus("progress");
  store.open("finding", "f1");
  assert.equal(next(store), null, "alone in its list");
});

test("Next from a record the list doesn't show starts at the top", async () => {
  const { store } = await loaded({
    findings: [finding("f1", { Severity: "High" }), finding("f2", { Severity: "Low", WriteUp: "" })],
  });
  store.setStatus("progress");
  store.open("finding", "f1");
  assert.deepEqual(next(store), ["finding", "f2"]);
});

test("Previous goes back through the list, skipping Done ones, and wraps to the end", async () => {
  const { store } = await loaded({
    findings: [
      finding("f1", { Severity: "High", WriteUp: "" }),
      finding("f2", { Severity: "Medium" }),
      finding("f3", { Severity: "Low", Requests: [] }),
    ],
    testCases: [testCase("t1", { Title: "A" }), testCase("t2", { Title: "B", Note: "" })],
  });
  store.open("testCase", "t2");
  assert.deepEqual(previous(store), ["finding", "f3"]);
  store.open("finding", "f3");
  assert.deepEqual(previous(store), ["finding", "f1"]);
  store.open("finding", "f1");
  assert.deepEqual(previous(store), ["testCase", "t2"]);
  store.setStatus("done");
  store.open("testCase", "t1");
  assert.deepEqual(previous(store), ["finding", "f2"]);
});

test("openPrevious opens the previous record, or keeps the open one when none is", async () => {
  const { store } = await loaded({
    findings: [finding("f1", { Severity: "High", WriteUp: "" }), finding("f2", { Severity: "Low", WriteUp: "" })],
  });
  store.open("finding", "f2");
  assert.deepEqual([store.openPrevious()].map((t) => [t.kind, t.record.ID]), [["finding", "f1"]]);
  assert.deepEqual(opened(store), ["finding", "f1"]);
  store.setQuery("Finding f1");
  store.open("finding", "f1");
  assert.equal(store.openPrevious(), null);
  assert.deepEqual(opened(store), ["finding", "f1"]);
});

test("openNext opens the next record, or keeps the open one when none is next", async () => {
  const { store } = await loaded({
    findings: [finding("f1", { Severity: "High", WriteUp: "" }), finding("f2", { Severity: "Low", WriteUp: "" })],
  });
  store.open("finding", "f1");
  assert.deepEqual(
    [store.openNext()].map((t) => [t.kind, t.record.ID]),
    [["finding", "f2"]],
  );
  assert.deepEqual(opened(store), ["finding", "f2"]);
  store.setQuery("Finding f2");
  store.open("finding", "f2");
  assert.equal(store.openNext(), null);
  assert.deepEqual(opened(store), ["finding", "f2"]);
});

test("severity counts follow the search and status but not the severity filter", async () => {
  const { store } = await loaded({
    findings: [
      finding("f1", { Severity: "High", Title: "SQL injection" }),
      finding("f2", { Severity: "High", Title: "SQL error leak", WriteUp: "" }),
      finding("f3", { Severity: "Low", Title: "SQL banner" }),
      finding("f4", { Severity: "Critical", Title: "Open redirect" }),
    ],
  });
  store.setQuery("sql");
  store.setStatus("done");
  store.setSeverities(["Low"]);
  assert.deepEqual(severityCountsOf(get(store)), {
    Critical: 0,
    High: 1,
    Medium: 0,
    Low: 1,
    Informational: 0,
  });
});

test("the category and tag menus list every value, counting what the other filters leave", async () => {
  const { store } = await loaded({
    testCases: [
      testCase("t1", { Category: "Auth", Tags: ["web", "api"] }),
      testCase("t2", { Category: "Auth", Tags: ["web"], Note: "" }),
      testCase("t3", { Category: "", Tags: ["api"] }),
      testCase("t4", { Category: "Input", Tags: [] }),
    ],
  });
  store.setStatus("done");
  store.setTags(["api"]);
  assert.deepEqual(testCaseCountsOf(get(store)), {
    categories: [
      { value: "Auth", count: 1 },
      { value: "Input", count: 0 },
      { value: "Uncategorized", count: 1 },
    ],
    tags: [
      { value: "api", count: 2 },
      { value: "web", count: 1 },
    ],
  });
  store.setCategories(["Input"]);
  assert.deepEqual(
    testCaseCountsOf(get(store)).tags,
    [
      { value: "api", count: 0 },
      { value: "web", count: 0 },
    ],
  );
});

// Each linked record as [kind, id].
const links = (store, kind, id) => {
  const state = get(store);
  const record = (kind === "finding" ? state.findings : state.testCases).find((r) => r.ID === id);
  return linkedOf(state, kind, record).map((entry) => [entry.kind, entry.record.ID]);
};

test("a finding links to its test case; a test case to its findings, most severe first", async () => {
  const { store } = await loaded({
    findings: [
      finding("f-low", { Severity: "Low", TestCaseID: "t1" }),
      finding("f-crit", { Severity: "Critical", TestCaseID: "t1" }),
      finding("f-none", { TestCaseID: null }),
      finding("f-gone", { TestCaseID: "deleted" }),
    ],
    testCases: [testCase("t1"), testCase("t2")],
  });
  assert.deepEqual(links(store, "finding", "f-low"), [["testCase", "t1"]]);
  assert.deepEqual(links(store, "finding", "f-none"), []);
  assert.deepEqual(links(store, "finding", "f-gone"), [], "a test case no longer in the Logbook");
  assert.deepEqual(links(store, "testCase", "t1"), [
    ["finding", "f-crit"],
    ["finding", "f-low"],
  ]);
  assert.deepEqual(links(store, "testCase", "t2"), []);
});

test("linked records ignore the filters", async () => {
  const { store } = await loaded({
    findings: [finding("f1", { Severity: "High", TestCaseID: "t1" })],
    testCases: [testCase("t1")],
  });
  store.setKind("testCases");
  assert.deepEqual(links(store, "testCase", "t1"), [["finding", "f1"]]);
});

test("Next follows the test cases as their groups show them", async () => {
  const { store } = await loaded({
    testCases: [
      testCase("a", { Title: "A", Category: "Web", Note: "" }),
      testCase("b", { Title: "B", Category: "Auth", Note: "" }),
      testCase("c", { Title: "C", Category: "Web", Note: "" }),
    ],
  });
  store.open("testCase", "b");
  assert.deepEqual(next(store), ["testCase", "a"], "Auth, then Web");
  store.open("testCase", "a");
  assert.deepEqual(next(store), ["testCase", "c"]);
  store.open("testCase", "c");
  assert.deepEqual(next(store), ["testCase", "b"], "wraps");
});

test("grouped by tag, Next visits a test case once, under its first tag", async () => {
  const { store } = await loaded({
    testCases: [
      testCase("a", { Title: "A", Tags: ["web"], Note: "" }),
      testCase("b", { Title: "B", Tags: ["api", "web"], Note: "" }),
      testCase("c", { Title: "C", Tags: [], Note: "" }),
    ],
  });
  store.setGrouping("testCases", "tag");
  store.open("testCase", "b");
  assert.deepEqual(next(store), ["testCase", "a"], "api: b; web: a, b; No tags: c");
  store.open("testCase", "a");
  assert.deepEqual(next(store), ["testCase", "c"], "b already visited under api");
});

test("the report review counts what the report holds, findings by severity", () => {
  const state = {
    findings: [
      finding("f1", { Severity: "High", Requests: ["r1", "r2"], Artifacts: [{ ID: "a1" }] }),
      finding("f2", { Severity: "High" }),
      finding("f3", { Severity: "Low" }),
    ],
    testCases: [testCase("t1", { Requests: ["r3"] }), testCase("t2")],
  };

  const review = reportOf(state, { includeTestCases: true });

  assert.deepEqual(review.severityCounts, { Critical: 0, High: 2, Medium: 0, Low: 1, Informational: 0 });
  assert.equal(review.findings.length, 3);
  assert.equal(review.testCases.length, 2);
  assert.equal(review.evidence, 6);
});

test("the report review lists the contents in report order", () => {
  // Findings by severity then score; test cases as ListTestCases gives them,
  // the newest first.
  const state = {
    findings: [
      finding("low", { Severity: "Low", CVSSScore: 3 }),
      finding("high-7", { Severity: "High", CVSSScore: 7 }),
      finding("high-8", { Severity: "High", CVSSScore: 8.5 }),
    ],
    testCases: [testCase("zeta", { Title: "Zeta" }), testCase("alpha", { Title: "Alpha" })],
  };

  const review = reportOf(state, { includeTestCases: true });

  assert.deepEqual(review.findings.map((f) => f.ID), ["high-8", "high-7", "low"]);
  assert.deepEqual(review.testCases.map((t) => t.ID), ["zeta", "alpha"]);
});

test("the report review's gaps are the missing required items, grouped by what is missing", () => {
  const state = {
    findings: [
      finding("f1", { TreatmentPlan: "", TestCaseID: null }),
      finding("f2", { TreatmentPlan: " ", CVSSVector: "", Requests: [] }),
    ],
    testCases: [testCase("t1", { Note: "", Category: "", Requests: [] })],
  };

  const review = reportOf(state, { includeTestCases: true });

  assert.deepEqual(
    review.gaps.map((g) => [g.kind, g.record.ID, g.key]),
    [
      ["finding", "f2", "CVSSVector"],
      ["finding", "f1", "TreatmentPlan"],
      ["finding", "f2", "TreatmentPlan"],
      ["finding", "f2", "Requests"],
      ["testCase", "t1", "Note"],
    ],
  );
  assert.deepEqual(
    review.gapGroups.map((g) => [g.label, g.items.length]),
    [
      ["No CVSS", 1],
      ["No treatment plan", 2],
      ["No requests", 1],
      ["No note", 1],
    ],
  );
});

test("the report review without test cases drops them and their gaps", () => {
  const state = {
    findings: [finding("f1", { WriteUp: "", Artifacts: [{ ID: "a1" }] })],
    testCases: [testCase("t1", { Note: "", Requests: ["r9", "r8"] })],
  };

  const review = reportOf(state, { includeTestCases: false });

  assert.deepEqual(review.testCases, []);
  assert.equal(review.evidence, 2);
  assert.deepEqual(review.gaps.map((g) => [g.record.ID, g.key]), [["f1", "WriteUp"]]);
});

test("retest statuses are Fixed, Partial, Vulnerable and sortRetests orders by TestedAt then ID", () => {
  assert.deepEqual(RETEST_STATUSES, ["Fixed", "Partial", "Vulnerable"]);
  const a = makeRetest("01930000-0000-7000-8000-000000000002", { TestedAt: "2026-11-08T10:00:00Z", Status: "Partial" });
  const b = makeRetest("01930000-0000-7000-8000-000000000001", { TestedAt: "2026-11-08T10:00:00Z", Status: "Vulnerable" });
  const c = makeRetest("01930000-0000-7000-8000-000000000003", { TestedAt: "2026-11-08T12:00:00+04:00", Status: "Fixed" }); // 08:00Z
  const d = makeRetest("01930000-0000-7000-8000-000000000004", { TestedAt: "2026-11-09T00:00:00Z", Status: "Fixed" });

  assert.deepEqual(
    sortRetests([d, a, c, b]).map((r) => r.ID),
    [c.ID, b.ID, a.ID, d.ID],
  );
  assert.equal(latestRetestOf(finding("f1", { Retests: [d, a, c, b] })).ID, d.ID);
  assert.equal(latestRetestOf(finding("f1", { Retests: [] })), null);
  assert.equal(latestRetestOf(finding("f1")), null);
});

test("retests never affect finding completeness or Ready status", () => {
  const ready = finding("f1", { Retests: [] });
  assert.equal(completenessOf("finding", ready).status, "done");
  assert.deepEqual([completenessOf("finding", ready).done, completenessOf("finding", ready).total], [4, 4]);

  const withVulnerable = finding("f1", { Retests: [makeRetest("rt1", { Status: "Vulnerable" })] });
  assert.equal(completenessOf("finding", withVulnerable).status, "done");

  const incompleteWithFixed = finding("f1", {
    TreatmentPlan: "",
    Retests: [makeRetest("rt1", { Status: "Fixed", Requests: ["r9"] })],
  });
  assert.equal(completenessOf("finding", incompleteWithFixed).status, "progress");
  assert.deepEqual([completenessOf("finding", incompleteWithFixed).done, completenessOf("finding", incompleteWithFixed).total], [3, 4]);
});

test("search matches a finding's retest notes", async () => {
  const { store } = await loaded({
    findings: [
      finding("retested", { Retests: [makeRetest("rt1", { Note: "Verified CSP nonce rotation" })] }),
      finding("other", { Retests: [] }),
    ],
  });
  store.setQuery("nonce");
  assert.deepEqual(listed(store), ["retested"]);
});

test("store retest actions create, update, link, unlink, save requests diff, and delete chronologically", async () => {
  const api = fakeLogbookApi({ findings: [finding("f1")] });
  const store = createLogbookStore(api);
  await store.populate();
  api.calls.length = 0;

  const created1 = await store.createRetest("f1", {
    Status: "Partial",
    Note: "Second chronologically",
    TestedAt: "2026-11-10T10:00:00Z",
    Requests: ["r2"],
  });
  assert.equal(created1.ok, true);
  assert.deepEqual(created1.retest.Requests, ["r2"]);

  const created0 = await store.createRetest("f1", {
    Status: "Vulnerable",
    Note: "First chronologically",
    TestedAt: "2026-11-08T10:00:00Z",
    Requests: [],
  });
  assert.equal(created0.ok, true);
  assert.deepEqual(
    get(store).findings[0].Retests.map((r) => [r.ID, r.Status]),
    [
      [created0.retest.ID, "Vulnerable"],
      [created1.retest.ID, "Partial"],
    ],
  );
  assert.equal(latestRetestOf(get(store).findings[0]).ID, created1.retest.ID);

  // Update preserves existing Requests on that retest and re-sorts when TestedAt changes.
  const updated = await store.updateRetest("f1", created1.retest.ID, {
    Status: "Fixed",
    Note: "Now fixed",
    TestedAt: "2026-11-07T10:00:00Z",
  });
  assert.equal(updated.ok, true);
  const retestsAfterUpdate = get(store).findings[0].Retests;
  assert.deepEqual(
    retestsAfterUpdate.map((r) => [r.ID, r.Status, r.Requests]),
    [
      [created1.retest.ID, "Fixed", ["r2"]],
      [created0.retest.ID, "Vulnerable", []],
    ],
  );

  // Link and unlink individual requests.
  assert.deepEqual(await store.linkRetestRequest("f1", created1.retest.ID, "r3"), { ok: true });
  assert.deepEqual(await store.unlinkRetestRequest("f1", created1.retest.ID, "r2"), { ok: true });
  assert.deepEqual(get(store).findings[0].Retests[0].Requests, ["r3"]);

  // saveRetestRequests links added and unlinks removed requests.
  assert.deepEqual(await store.saveRetestRequests("f1", created1.retest.ID, ["r3", "r4", "r5"]), { ok: true });
  assert.deepEqual(get(store).findings[0].Retests[0].Requests, ["r3", "r4", "r5"]);
  assert.deepEqual(await store.saveRetestRequests("f1", created1.retest.ID, ["r4"]), { ok: true });
  assert.deepEqual(get(store).findings[0].Retests[0].Requests, ["r4"]);

  // Delete removes only that retest.
  assert.deepEqual(await store.deleteRetest("f1", created1.retest.ID), { ok: true });
  assert.deepEqual(
    get(store).findings[0].Retests.map((r) => r.ID),
    [created0.retest.ID],
  );
});

test("deleteRetest failure leaves the retest intact and returns the error", async () => {
  const existing = makeRetest("rt1", { FindingID: "f1", Status: "Vulnerable" });
  const api = fakeLogbookApi({ findings: [finding("f1", { Retests: [existing] })], fail: "deleteFindingRetest" });
  const store = createLogbookStore(api);
  await store.populate();

  const res = await store.deleteRetest("f1", "rt1");
  assert.equal(res.ok, false);
  assert.ok(res.error);
  assert.deepEqual(get(store).findings[0].Retests.map((r) => r.ID), ["rt1"]);
});
