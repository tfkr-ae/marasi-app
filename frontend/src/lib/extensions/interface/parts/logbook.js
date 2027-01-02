// Findings, retests, test cases and their artifacts. Marasi's Lua API names
// the methods, arguments and results.
import { fields, FILE, filled, id, listOf, number, string } from "../arguments.js";
import { refuse } from "../refusal.js";
import { send } from "../request.js";
import { toArtifact, toFullRecord, toFullRetest, toRecord, toRetest } from "../shapes.js";

const READ = "logbook:read";
const WRITE = "logbook:write";

// Null and "" take the finding out of its test case.
const testCase = Object.assign((value, what) => (value === null || value === "" ? null : id(value, what)), { takesNull: true });

const RECORDS = {
  finding: {
    path: "/finding",
    checks: { title: filled, severity: string, cvss_vector: string, cvss_score: number, writeup: string, treatment_plan: string, test_case_id: testCase },
  },
  test_case: {
    path: "/test-case",
    checks: { title: filled, description: string, category: string, tags: listOf(string), note: string },
  },
};

const RETEST_CHECKS = { status: filled, note: string, tested_at: string };

const read = (run) => ({ permission: READ, run });
const write = (run) => ({ permission: WRITE, run });

/** The operations of one kind of record. */
function operationsOf(kind, { path, checks }) {
  const at = (record) => `${path}/${id(record, "id")}`;
  const pair = (request) => id(request, "request_id");
  return {
    // The short list leaves out the texts.
    [`logbook.list_${kind}s`]: read(async (mount) => (await send(mount, "GET", path, { query: { full: true } })).items.map(toRecord)),
    [`logbook.get_${kind}`]: read(async (mount, record) => toFullRecord(await send(mount, "GET", at(record)))),
    [`logbook.create_${kind}`]: write(async (mount, given) => {
      const body = fields(given, { ...checks, requests: listOf(id) }, { what: "fields", required: ["title"] });
      return toRecord(await send(mount, "POST", path, { body }));
    }),
    [`logbook.update_${kind}`]: write(async (mount, record, given) => toRecord(await send(mount, "POST", at(record), { body: fields(given, checks, { what: "fields" }) }))),
    [`logbook.delete_${kind}`]: write(async (mount, record) => void (await send(mount, "DELETE", at(record)))),
    [`logbook.link_${kind}`]: write(async (mount, record, request) => void (await send(mount, "POST", `${at(record)}/traffic`, { body: { id: pair(request) } }))),
    [`logbook.unlink_${kind}`]: write(async (mount, record, request) => void (await send(mount, "DELETE", `${at(record)}/traffic/${pair(request)}`))),
    [`logbook.create_${kind}_artifact`]: write(async (mount, record, file) => {
      const to = `${at(record)}/artifact`;
      const { filename, mime_type, data } = fields(file, FILE, { what: "artifact", required: ["filename", "data"] });
      return toArtifact(await send(mount, "POST", to, { query: { filename }, raw: data, contentType: mime_type }));
    }),
  };
}

const retestsAt = (finding) => `/finding/${id(finding, "finding_id")}/retest`;
const retestAt = (finding, retest) => `${retestsAt(finding)}/${id(retest, "retest_id")}`;

const EVENTS = new Map([
  ["finding.created", "finding.created"],
  ["finding.updated", "finding.updated"],
  ["finding.deleted", "finding.deleted"],
  ["finding.linked", "finding.linked"],
  ["finding.unlinked", "finding.unlinked"],
  ["finding.retest.created", "finding.retest.created"],
  ["finding.retest.updated", "finding.retest.updated"],
  ["finding.retest.deleted", "finding.retest.deleted"],
  ["finding.retest.linked", "finding.retest.linked"],
  ["finding.retest.unlinked", "finding.retest.unlinked"],
  ["test_case.created", "test-case.created"],
  ["test_case.updated", "test-case.updated"],
  ["test_case.deleted", "test-case.deleted"],
  ["test_case.linked", "test-case.linked"],
  ["test_case.unlinked", "test-case.unlinked"],
  ["artifact.created", "artifact.created"],
  ["artifact.deleted", "artifact.deleted"],
]);

export const logbook = {
  operations: {
    ...operationsOf("finding", RECORDS.finding),
    ...operationsOf("test_case", RECORDS.test_case),
    "logbook.list_finding_retests": read(async (mount, finding) => (await send(mount, "GET", retestsAt(finding))).items.map(toFullRetest)),
    "logbook.get_finding_retest": read(async (mount, finding, retest) => toFullRetest(await send(mount, "GET", retestAt(finding, retest)))),
    "logbook.create_finding_retest": write(async (mount, finding, given) => {
      const to = retestsAt(finding);
      const body = fields(given, { ...RETEST_CHECKS, requests: listOf(id) }, { what: "fields", required: ["status"] });
      return toRetest(await send(mount, "POST", to, { body }));
    }),
    "logbook.update_finding_retest": write(async (mount, finding, retest, given) => {
      const to = retestAt(finding, retest);
      const body = fields(given, RETEST_CHECKS, { what: "fields" });
      return toRetest(await send(mount, "POST", to, { body }));
    }),
    "logbook.delete_finding_retest": write(async (mount, finding, retest) => void (await send(mount, "DELETE", retestAt(finding, retest)))),
    "logbook.link_finding_retest": write(async (mount, finding, retest, request) => void (await send(mount, "POST", `${retestAt(finding, retest)}/traffic`, { body: { id: id(request, "request_id") } }))),
    "logbook.unlink_finding_retest": write(async (mount, finding, retest, request) => void (await send(mount, "DELETE", `${retestAt(finding, retest)}/traffic/${id(request, "request_id")}`))),
    "logbook.get_artifact": read(async (mount, artifact) => {
      const at = `/artifact/${id(artifact, "id")}`;
      const [meta, data] = await Promise.all([send(mount, "GET", at), send(mount, "GET", `${at}/content`, { as: "bytes" })]);
      return { ...toArtifact(meta), data };
    }),
    "logbook.delete_artifact": write(async (mount, artifact) => void (await send(mount, "DELETE", `/artifact/${id(artifact, "id")}`))),
  },
  sources: {
    logbook: {
      permission: READ,
      listen(mount, name, forward) {
        if (!EVENTS.has(name)) throw refuse("unknown_event", `logbook has no event ${name}, only: ${[...EVENTS.keys()].join(", ")}`);
        return mount.app.service.on(EVENTS.get(name), forward);
      },
    },
  },
};
