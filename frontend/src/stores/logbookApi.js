// The Logbook's api over the service client: findings, test cases, their
// links and artifacts, the linked pairs, and report export. Each call maps
// the control API's snake_case answer to the PascalCase records
// createLogbookStore keeps (what the bindings gave before), so the store and
// the components read the same fields.
//
// Findings and test cases list in full (`?full=1`), each item as its per-id
// read gives it. Files reach the disk through `saveFile`,
// the Go SaveFileAs binding: (title, defaultName, filterName, filterPattern,
// contentBase64) -> saved path, or "" when cancelled.

import { encodeBase64Bytes } from "../lib/service/bytes.js";
import { readPair, readTraffic, toDetails } from "./trafficApi.js";

/** An artifact's metadata, from the service's artifact. */
export function toArtifact(a) {
  return {
    ID: a.id,
    Filename: a.filename,
    MimeType: a.mime_type,
    Size: a.size,
    TestCaseID: a.test_case_id ?? null,
    FindingID: a.finding_id ?? null,
    CreatedAt: a.created_at,
  };
}

/** A finding retest, from GET /finding/{id}/retest or embedded in a finding. */
export function toRetest(r) {
  return {
    ID: r.id,
    FindingID: r.finding_id,
    Status: r.status,
    Note: r.note ?? "",
    TestedAt: r.tested_at,
    CreatedAt: r.created_at,
    Requests: (r.items ?? []).map((item) => item.id),
  };
}

const linksOf = (record) => ({
  Requests: (record.items ?? []).map((item) => (typeof item === "string" ? item : item.id)),
  Artifacts: (record.artifacts ?? []).map(toArtifact),
});

/** A finding, from GET /finding/{id} (with items, artifacts and retests) or a write. */
export function toFinding(f) {
  return {
    ID: f.id,
    TestCaseID: f.test_case_id ?? null,
    Title: f.title,
    Severity: f.severity,
    CVSSVector: f.cvss_vector ?? "",
    CVSSScore: f.cvss_score ?? 0,
    WriteUp: f.writeup ?? "",
    TreatmentPlan: f.treatment_plan ?? "",
    CreatedAt: f.created_at,
    ...linksOf(f),
    Retests: (f.retests ?? []).map(toRetest),
  };
}

/** A test case, from GET /test-case/{id} (with items and artifacts) or a write. */
export function toTestCase(t) {
  return {
    ID: t.id,
    Title: t.title,
    Description: t.description ?? "",
    Category: t.category ?? "",
    Tags: t.tags ?? [],
    Note: t.note ?? "",
    CreatedAt: t.created_at,
    ...linksOf(t),
  };
}

// The route each kind lives under.
const ROUTE = { finding: "/finding", testCase: "/test-case" };

// Every record of `kind` in full, with linked pairs as ids only, in one call.
async function listFull(client, kind, map) {
  const list = await client.get(ROUTE[kind], { full: 1, links: "ids" });
  return (list?.items ?? []).map(map);
}

const findingFields = (f) => ({
  title: f.Title,
  severity: f.Severity ?? "",
  // The service works the score out from the vector.
  cvss_vector: f.CVSSVector ?? "",
  writeup: f.WriteUp ?? "",
  treatment_plan: f.TreatmentPlan ?? "",
  test_case_id: f.TestCaseID || null,
});

const testCaseFields = (t) => ({
  title: t.Title,
  description: t.Description ?? "",
  category: t.Category ?? "",
  tags: t.Tags ?? [],
  note: t.Note ?? "",
});

const retestMutationFields = ({ Status, Note, TestedAt } = {}) => ({
  ...(Status !== undefined ? { status: Status } : {}),
  ...(Note !== undefined ? { note: Note } : {}),
  ...(TestedAt ? { tested_at: TestedAt } : {}),
});

// The report body POST /report takes, from the export's details.
function reportBody(template, metadata) {
  const day = (value) => String(value ?? "").slice(0, 10);
  const custom = metadata.custom_properties ?? {};
  return {
    template,
    title: metadata.title,
    client: metadata.client,
    type: metadata.type,
    scope: metadata.scope,
    assessor: metadata.assessor,
    start: day(metadata.start),
    end: day(metadata.end),
    is_draft: metadata.is_draft !== false,
    truncate_length: Number(metadata.truncate_length) || 0,
    include_test_cases: custom.include_test_cases !== false,
    created_at: metadata.created_at ?? new Date().toISOString(),
    custom_properties: custom,
  };
}

// The report's file name: its title, with the template's extension once.
function reportFilename(template, title) {
  const at = template.lastIndexOf(".");
  const ext = at > 0 ? template.slice(at) : "";
  return ext && !title.endsWith(ext) ? `${title}${ext}` : title;
}

export function createLogbookApi(client, { saveFile }) {
  // The create links its requests: the service saves the record with all of
  // them, or refuses and creates nothing. Its answer doesn't list them.
  const draft = async (kind, body, requestIds, map) => {
    const requests = [...(requestIds ?? [])];
    const created = map(await client.post(ROUTE[kind], requests.length ? { ...body, requests } : body));
    return { ...created, Requests: requests };
  };
  const upload = (kind) => async (id, file) =>
    toArtifact(
      await client.request("POST", `${ROUTE[kind]}/${id}/artifact`, {
        query: { filename: file.name },
        raw: file,
        contentType: file.type || "application/octet-stream",
      }),
    );
  const artifactWithBytes = async (id) => {
    const [meta, bytes] = await Promise.all([
      client.get(`/artifact/${id}`),
      client.request("GET", `/artifact/${id}/content`, { as: "bytes" }),
    ]);
    return { ...toArtifact(meta), Data: bytes };
  };

  return {
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),
    listFindings: () => listFull(client, "finding", toFinding),
    listTestCases: () => listFull(client, "testCase", toTestCase),
    getFinding: async (id) => toFinding(await client.get(`/finding/${id}`)),
    getTestCase: async (id) => toTestCase(await client.get(`/test-case/${id}`)),
    getPair: async (id, parts) => {
      const pair = await readPair(client, id, { raw: parts?.raw !== false });
      return pair && toDetails(pair);
    },
    // A record's linked pairs as traffic rows, without their bodies: every
    // type, oldest first, `limit` of them at most.
    listLinkedRows: async (kind, id, limit) => {
      const field = kind === "finding" ? "finding" : "test_case";
      const page = await readTraffic(
        client,
        { Query: `${field} = "${id}"`, OrderBy: "number", Direction: "forward", Cursor: "", AsOf: "", Limit: Math.max(1, limit) },
        null,
      );
      if (page.QueryError) throw new Error(page.QueryError.Message);
      return page.Items;
    },
    getArtifact: artifactWithBytes,
    async downloadArtifact(id) {
      const artifact = await artifactWithBytes(id);
      return !!(await saveFile("Save Artifact", artifact.Filename, "", "", encodeBase64Bytes(artifact.Data)));
    },
    // Placeholder fields: Save writes the real ones next.
    createDraftFinding: (requestIds, testCaseId) =>
      draft(
        "finding",
        {
          title: "Draft Finding",
          severity: "High",
          writeup: "Writeup",
          ...(testCaseId ? { test_case_id: testCaseId } : {}),
        },
        requestIds,
        toFinding,
      ),
    createDraftTestCase: (requestIds) =>
      draft(
        "testCase",
        { title: "Draft Test Case", description: "Test Case Description", category: "XSS", tags: [], note: "Test Note" },
        requestIds,
        toTestCase,
      ),
    saveFinding: async (f) => toFinding(await client.post(`/finding/${f.ID}`, findingFields(f))),
    saveTestCase: async (t) => toTestCase(await client.post(`/test-case/${t.ID}`, testCaseFields(t))),
    linkRequestToFinding: (id, request) => client.post(`/finding/${id}/traffic`, { id: request }),
    unlinkRequestFromFinding: (id, request) => client.del(`/finding/${id}/traffic/${request}`),
    linkRequestToTestCase: (id, request) => client.post(`/test-case/${id}/traffic`, { id: request }),
    unlinkRequestFromTestCase: (id, request) => client.del(`/test-case/${id}/traffic/${request}`),
    saveArtifactToFinding: upload("finding"),
    saveArtifactToTestCase: upload("testCase"),
    deleteArtifact: (id) => client.del(`/artifact/${id}`),
    deleteFinding: (id) => client.del(`/finding/${id}`),
    deleteTestCase: (id) => client.del(`/test-case/${id}`),

    listFindingRetests: async (findingId) =>
      ((await client.get(`/finding/${findingId}/retest`))?.items ?? []).map(toRetest),
    getFindingRetest: async (findingId, retestId) =>
      toRetest(await client.get(`/finding/${findingId}/retest/${retestId}`)),
    async createFindingRetest(findingId, { Status, Note, TestedAt, Requests } = {}) {
      const requests = [...(Requests ?? [])];
      const body = {
        ...retestMutationFields({ Status, Note, TestedAt }),
        ...(requests.length ? { requests } : {}),
      };
      const created = toRetest(await client.post(`/finding/${findingId}/retest`, body));
      return { ...created, Requests: requests };
    },
    updateFindingRetest: async (findingId, retestId, fields) =>
      toRetest(await client.post(`/finding/${findingId}/retest/${retestId}`, retestMutationFields(fields))),
    deleteFindingRetest: (findingId, retestId) => client.del(`/finding/${findingId}/retest/${retestId}`),
    linkRequestToRetest: (findingId, retestId, requestId) =>
      client.post(`/finding/${findingId}/retest/${retestId}/traffic`, { id: requestId }),
    unlinkRequestFromRetest: (findingId, retestId, requestId) =>
      client.del(`/finding/${findingId}/retest/${retestId}/traffic/${requestId}`),

    listTemplates: async () => ((await client.get("/report/template"))?.items ?? []).map((t) => t.name),
    restoreDefaultTemplate: () => client.post("/report/template/restore"),
    // Renders the report on the service and saves it; false when cancelled.
    async exportReport(template, metadata) {
      const bytes = await client.request("POST", "/report", { body: reportBody(template, metadata), as: "bytes" });
      return !!(await saveFile("Save Report", reportFilename(template, metadata.title ?? "Report"), "", "", encodeBase64Bytes(bytes)));
    },
  };
}
