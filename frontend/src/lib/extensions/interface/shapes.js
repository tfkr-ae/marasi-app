// The control API's answers in the Lua API's shapes, which the SDK has
// (`marasi extension api`). frontend/interface-checks/cases/project.js checks
// each against what Lua gives for the same thing.
import { decodeBase64Bytes } from "../../service/bytes.js";

/** A time as Lua gives it: in UTC, with its fraction as it was. Null for none. */
export function utc(time) {
  const [, seconds, fraction = "", zone] = /^(.{19})(\.\d+)?([+-]\d\d:\d\d)$/.exec(time ?? "") ?? [];
  return zone ? `${new Date(seconds + zone).toISOString().slice(0, 19)}${fraction}Z` : (time ?? null);
}

const protocol = (name) => name || "http/1.1";
const answered = ({ status_code, responded_at }) => (status_code === -1 ? null : utc(responded_at));

/** A pair in a list. */
export const toSummary = (item) => ({
  ...item,
  requested_at: utc(item.requested_at),
  responded_at: answered(item),
  client_protocol: protocol(item.client_protocol),
  origin_protocol: protocol(item.origin_protocol),
});

const raw = (base64) => decodeBase64Bytes(base64) ?? new Uint8Array();

/** A whole pair, its raw messages as bytes. */
export const toPair = (pair) => ({
  ...pair,
  client_protocol: protocol(pair.client_protocol),
  origin_protocol: protocol(pair.origin_protocol),
  request: { ...pair.request, id: pair.id, metadata: pair.metadata, raw: raw(pair.request.raw), requested_at: utc(pair.request.requested_at) },
  response: { ...pair.response, id: pair.id, metadata: pair.metadata, raw: raw(pair.response.raw), responded_at: answered(pair.response) },
});

export const toArtifact = (artifact) => ({ ...artifact, created_at: utc(artifact.created_at) });

/** A finding or test case, without its pairs and artifacts. */
export function toRecord({ items, artifacts, ...record }) {
  return { ...record, created_at: utc(record.created_at) };
}

/** A finding or test case with its pairs and artifacts, which don't name it again. */
export const toFullRecord = (record) => ({
  ...toRecord(record),
  items: record.items.map(toSummary),
  artifacts: record.artifacts.map(({ test_case_id, finding_id, ...artifact }) => toArtifact(artifact)),
});

export const toRule = ({ builtin, ...rule }) => ({ ...rule, owner_id: rule.owner_id ?? "", orphaned: rule.orphaned ?? false });

export const toDocument = (doc) => ({ ...doc, created_at: utc(doc.created_at), updated_at: utc(doc.updated_at) });
