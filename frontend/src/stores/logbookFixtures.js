// Shared record builders, settle timers and recording fake bindings for the
// Logbook store test suites.
import { createLogbookStore } from "./createLogbookStore.js";

export const retest = (id, fields = {}) => ({
  ID: id,
  FindingID: "f1",
  Status: "Partial",
  Note: "",
  TestedAt: "2026-11-08T10:00:00Z",
  CreatedAt: "2026-11-08T10:00:00Z",
  Requests: [],
  ...fields,
});

export const finding = (id, fields = {}) => ({
  ID: id,
  Title: `Finding ${id}`,
  Severity: "Medium",
  CVSSScore: 0,
  CVSSVector: "",
  WriteUp: "",
  TreatmentPlan: "",
  Requests: [],
  TestCaseID: null,
  Artifacts: [],
  Retests: [],
  ...fields,
});

export const testCase = (id, fields = {}) => ({
  ID: id,
  Title: `Test case ${id}`,
  Description: "",
  Category: "",
  Tags: [],
  Note: "",
  Requests: [],
  Artifacts: [],
  ...fields,
});

// Fake settle timers: settle() fires every queued timeout and waits one turn.
export function settleTimers() {
  let due = [];
  const timers = {
    setTimeout: (fn) => {
      const timer = { fn };
      due.push(timer);
      return timer;
    },
    clearTimeout: (timer) => (due = due.filter((t) => t !== timer)),
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const settle = async () => {
    const run = due;
    due = [];
    run.forEach((t) => t.fn());
    await flush();
  };
  return { timers, flush, settle };
}

// Records every binding call; `fail` names one that rejects.
export function fakeLogbookApi({ findings = [], testCases = [], fail = null } = {}) {
  const calls = [];
  let ids = 0;
  const call =
    (name, result = () => undefined) =>
    async (...args) => {
      calls.push([name, ...args]);
      if (name === fail) throw new Error(`${name}: reporting_failed: disk full`);
      return result(...args);
    };
  return {
    calls,
    names: () => calls.map(([name]) => name),
    listFindings: call("listFindings", () => findings.map((f) => ({ ...f }))),
    listTestCases: call("listTestCases", () => testCases.map((t) => ({ ...t }))),
    createDraftFinding: call("createDraftFinding", (requestIds, testCaseId) => ({
      ...finding("new-f"),
      Title: "Draft Finding",
      Requests: requestIds,
      TestCaseID: testCaseId,
    })),
    createDraftTestCase: call("createDraftTestCase", (requestIds) => ({
      ...testCase("new-t"),
      Title: "Draft Test Case",
      Requests: requestIds,
    })),
    saveFinding: call("saveFinding"),
    saveTestCase: call("saveTestCase"),
    linkRequestToFinding: call("linkRequestToFinding"),
    unlinkRequestFromFinding: call("unlinkRequestFromFinding"),
    linkRequestToTestCase: call("linkRequestToTestCase"),
    unlinkRequestFromTestCase: call("unlinkRequestFromTestCase"),
    saveArtifactToFinding: call("saveArtifactToFinding", (id, f) => ({
      ID: `art-${++ids}`,
      Filename: f.name,
      MimeType: f.type,
      Size: f.size,
    })),
    saveArtifactToTestCase: call("saveArtifactToTestCase", (id, f) => ({
      ID: `art-${++ids}`,
      Filename: f.name,
      MimeType: f.type,
      Size: f.size,
    })),
    deleteArtifact: call("deleteArtifact"),
    deleteFinding: call("deleteFinding"),
    deleteTestCase: call("deleteTestCase"),
    listFindingRetests: call("listFindingRetests", () => []),
    getFindingRetest: call("getFindingRetest", (findingId, retestId) => retest(retestId, { FindingID: findingId })),
    createFindingRetest: call("createFindingRetest", (findingId, fields = {}) =>
      retest(`rt-${++ids}`, {
        FindingID: findingId,
        Status: fields.Status ?? "Fixed",
        Note: fields.Note ?? "",
        TestedAt: fields.TestedAt ?? "2026-11-08T10:00:00Z",
        Requests: [...(fields.Requests ?? [])],
      }),
    ),
    updateFindingRetest: call("updateFindingRetest", (findingId, retestId, fields = {}) => ({
      ID: retestId,
      FindingID: findingId,
      Status: fields.Status ?? "Fixed",
      Note: fields.Note ?? "",
      TestedAt: fields.TestedAt ?? "2026-11-08T10:00:00Z",
      CreatedAt: "2026-11-08T10:00:00Z",
      Requests: [],
    })),
    deleteFindingRetest: call("deleteFindingRetest"),
    linkRequestToRetest: call("linkRequestToRetest"),
    unlinkRequestFromRetest: call("unlinkRequestFromRetest"),
  };
}

export async function loadedLogbook(records = {}) {
  const api = fakeLogbookApi(records);
  const store = createLogbookStore(api);
  await store.populate();
  api.calls.length = 0;
  return { api, store };
}
