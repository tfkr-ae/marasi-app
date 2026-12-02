// The Armory's api over the service client: each call reads a control API
// route and maps its snake_case answer to the shapes createArmoryStore and
// the Armory's components read (the old bindings' PascalCase). The keys keep
// the old binding names, so the store's logic is unchanged. The mappers for
// stream events (toTemplate, toRun, toWordlists) live here too; traffic
// events use trafficApi.js's toRequestEvent and toResponseEvent.
//
// Calls with no single route are composed: the run's traffic and group
// counts (GET /traffic narrowed to the run's metadata).

import { runQuery } from "./createArmoryRunTraffic.js";

/** The most pairs one GET /traffic page holds. */
export const TRAFFIC_PAGE_LIMIT = 500;

/** A template, from a template route or armory.template.* events. */
export function toTemplate(template) {
  return {
    ID: template.id,
    Name: template.name,
    Description: template.description ?? "",
    RawTemplate: template.raw_template ?? "",
    // The message framing ("grpc", "grpc-web" or "connect") of a template
    // with a message-form body; "" for one with none.
    Framing: template.framing ?? "",
  };
}

/** A run, from a run route or armory.run.* events. */
export function toRun(run) {
  return {
    ID: run.id,
    TemplateID: run.template_id,
    TemplateSnapshot: run.template_snapshot,
    // The template's framing when the run was made; "" for none.
    TemplateFraming: run.template_framing ?? "",
    UseHTTPS: run.use_https,
    Wordlists: run.wordlists ?? [],
    Status: run.status,
    AttackType: run.attack_type,
    MaxConcurrent: run.max_concurrent,
    CreatedAt: run.created_at,
    StartedAt: run.started_at ?? null,
    FinishedAt: run.finished_at ?? null,
    // The requests it stored as pairs and the ones it built but didn't send.
    Progress: {
      Entries: run.progress?.entries ?? 0,
      FailedAttempts: run.progress?.failed_attempts ?? 0,
    },
  };
}

/**
 * A failed attempt, from GET /armory/run/{id}/failed-attempts or the
 * armory.failed_attempt.created event: a request the run built from its
 * payloads but didn't send, since a message didn't encode.
 */
export function toFailedAttempt(attempt) {
  return {
    ID: attempt.id,
    Payloads: (attempt.payloads ?? []).map((p) => ({ Position: p.position, Value: p.value })),
    Error: attempt.error ?? "",
    CreatedAt: attempt.created_at,
  };
}

/** The wordlists, from GET /wordlist or wordlist.* events. */
export function toWordlists(list) {
  return (list?.items ?? []).map((item) => ({ Name: item.name, Size: item.size }));
}

/** The statuses of a run that has started and not finished. */
export const ACTIVE_RUN_STATUSES = Object.freeze(["in_progress", "paused"]);

/** Whether a run has started and not finished: in progress or paused. */
export const isActiveRun = (run) => ACTIVE_RUN_STATUSES.includes(run.Status);

/** Whether a run is paused: it sends nothing until it is resumed. */
export const isPausedRun = (run) => run.Status === "paused";

/** A pair in a traffic page, in the row fields the run table reads. */
export function toPairSummary(pair) {
  return {
    ID: pair.id,
    Number: pair.number,
    Scheme: pair.scheme,
    Method: pair.method,
    Host: pair.host,
    Path: pair.path,
    Status: pair.status,
    StatusCode: pair.status_code,
    ContentType: pair.content_type,
    Length: pair.length,
    Metadata: pair.metadata ?? {},
    RequestedAt: pair.requested_at,
    RespondedAt: pair.responded_at ?? null,
    Highlight: pair.highlight ?? null,
    UpstreamProxy: pair.upstream_proxy ?? null,
    ClientProtocol: pair.client_protocol ?? "",
    OriginProtocol: pair.origin_protocol ?? "",
    // The grpc-status a gRPC call's response ended with; null for any other pair.
    GrpcStatus: pair.grpc_status ?? null,
    // The streamed state (GLOSSARY Streamed pair), as on Ledger rows.
    Streamed: pair.streamed ?? null,
  };
}


const templatePath = (id) => `/armory/template/${encodeURIComponent(id)}`;
const runPath = (id) => `/armory/run/${encodeURIComponent(id)}`;

export function createArmoryApi(client) {
  async function templateSummaries() {
    const list = await client.get("/armory/template");
    return list?.items ?? [];
  }

  async function runsOf(templateId) {
    const list = await client.get(`${templatePath(templateId)}/run`);
    return (list?.items ?? []).map(toRun);
  }

  async function createTemplate(name, description, rawTemplate) {
    return toTemplate(await client.post("/armory/template", { name, description, raw_template: rawTemplate }));
  }

  // One GET /traffic page; Limit over the service's cap reads several.
  async function queryPage(query, req) {
    const want = req.Limit > 0 ? req.Limit : TRAFFIC_PAGE_LIMIT;
    const items = [];
    let cursor = req.Cursor || undefined;
    let asOf = req.AsOf || undefined;
    let page;
    do {
      page = await client.get("/traffic", {
        q: query,
        order_by: req.OrderBy || "requested_at",
        cursor,
        direction: req.Direction || undefined,
        as_of: asOf,
        limit: Math.min(want - items.length, TRAFFIC_PAGE_LIMIT),
      });
      // Each page comes in reverse display order.
      items.push(...[...(page.items ?? [])].reverse().map(toPairSummary));
      cursor = page.next_cursor ?? undefined;
      asOf = asOf ?? page.as_of ?? undefined;
    } while (cursor && items.length < want);
    return {
      Items: items,
      NextCursor: page.next_cursor ?? null,
      AsOf: asOf ?? "",
      IndexComplete: page.index?.complete !== false,
    };
  }

  return {
    async GetArmoryTemplates() {
      const summaries = await templateSummaries();
      return Promise.all(summaries.map(async (t) => toTemplate(await client.get(templatePath(t.id)))));
    },
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),
    CreateArmoryTemplate: (name, description, rawTemplate) => createTemplate(name, description, rawTemplate),
    // The template Marasi builds from the pair's request, as the CLI's
    // --from-pair does: escaped so it renders back to the capture, and a
    // gRPC, gRPC-Web or Connect call as a message-form body.
    CreateArmoryTemplateFromRequest: async (requestId) =>
      toTemplate(await client.post(`/armory/template/from-pair/${encodeURIComponent(requestId)}`)),
    async UpdateArmoryTemplate(id, name, description, rawTemplate) {
      return toTemplate(await client.post(templatePath(id), { name, description, raw_template: rawTemplate }));
    },
    DeleteArmoryTemplate: (id) => client.del(templatePath(id)),

    GetArmoryRuns: runsOf,
    GetArmoryRun: async (id) => toRun(await client.get(runPath(id))),
    // The requests the run built but didn't send, oldest first.
    async GetArmoryFailedAttempts(id) {
      const list = await client.get(`${runPath(id)}/failed-attempts`);
      return (list?.items ?? []).map(toFailedAttempt);
    },
    // Every template's active runs, in progress or paused, in one call.
    async GetActiveArmoryRuns() {
      const list = await client.get("/armory/run", { status: ACTIVE_RUN_STATUSES.join(",") });
      return (list?.items ?? []).map(toRun);
    },
    ValidateArmoryRun: (rawTemplate, attackType, wordlists, maxConcurrent) =>
      client.post("/armory/run/validate", {
        raw_template: rawTemplate,
        attack_type: attackType,
        wordlists,
        max_concurrent: maxConcurrent,
      }),
    async CreateArmoryRun(templateId, attackType, useHTTPS, wordlists, maxConcurrent) {
      return toRun(
        await client.post("/armory/run", {
          template_id: templateId,
          attack_type: attackType,
          use_https: useHTTPS,
          wordlists,
          max_concurrent: maxConcurrent,
        }),
      );
    },
    StartArmoryRun: async (id) => toRun(await client.post(`${runPath(id)}/start`)),
    CancelArmoryRun: async (id) => toRun(await client.post(`${runPath(id)}/cancel`)),
    // A paused run reads paused at once; requests already being sent still
    // finish, so its progress may rise by up to its max_concurrent.
    PauseArmoryRun: async (id) => toRun(await client.post(`${runPath(id)}/pause`)),
    ResumeArmoryRun: async (id) => toRun(await client.post(`${runPath(id)}/resume`)),
    DeleteArmoryRun: (id) => client.del(runPath(id)),

    GetArmoryWordlists: async () => toWordlists(await client.get("/wordlist")),
    async PreviewArmoryWordlist(name, limit) {
      const preview = await client.get(`/wordlist/${encodeURIComponent(name)}`, { limit });
      return preview?.items ?? [];
    },

    // The run's pairs, whatever their content type, under req.Filter and
    // narrowed by req.Query.
    QueryArmoryRunTraffic: (runId, req = {}) => queryPage(runQuery(runId, req.Query, req.Filter), req),
    // The run's pairs under `filter` counted by `field` up to asOf ("" for
    // the newest).
    async CountArmoryRunTraffic(runId, field, asOf = "", filter = "") {
      const counts = await client.get("/traffic/count/by-field", {
        q: runQuery(runId, "", filter),
        field,
        as_of: asOf || undefined,
      });
      return {
        Counts: (counts?.items ?? []).map((c) => ({ Value: c.value, Count: c.count })),
        AsOf: counts?.as_of ?? "",
      };
    },
  };
}
