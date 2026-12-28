// Findings, test cases and their artifacts. Marasi's Lua API names the
// methods, arguments and results, but has none for artifacts yet: those are
// shaped like an attachment of a Document.
import { bytes, fields, filled, id, listOf, mimeType, number, string } from "../arguments.js";
import { send } from "../request.js";
import { toArtifact, toFullRecord, toRecord } from "../shapes.js";

const READ = "logbook:read";
const WRITE = "logbook:write";

// Null and "" take the finding out of its test case.
const testCase = Object.assign((value, what) => (value === null || value === "" ? null : id(value, what)), { takesNull: true });

const FILE = { filename: filled, mime_type: mimeType, data: bytes };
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

export const logbook = {
  operations: {
    ...operationsOf("finding", RECORDS.finding),
    ...operationsOf("test_case", RECORDS.test_case),
    "logbook.get_artifact": read(async (mount, artifact) => {
      const at = `/artifact/${id(artifact, "id")}`;
      const [meta, data] = await Promise.all([send(mount, "GET", at), send(mount, "GET", `${at}/content`, { as: "bytes" })]);
      return { ...toArtifact(meta), data };
    }),
    "logbook.delete_artifact": write(async (mount, artifact) => void (await send(mount, "DELETE", `/artifact/${id(artifact, "id")}`))),
  },
};
