// The Armory's api over the service client: each call reads a control API
// route and maps its snake_case answer to the shapes createArmoryStore and
// the Armory's components read (the old bindings' PascalCase). The keys keep
// the old binding names. The mappers for stream events (toTemplate, toRun,
// toWordlists) live here too; traffic events use trafficApi.js's
// toRequestEvent and toResponseEvent.

import { runQuery } from "./createArmoryRunTraffic.js";
import { toScopeRule } from "./scopeApi.js";
import { readTraffic } from "./trafficApi.js";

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
    // The template's framing when the run was made; "" for none.
    TemplateFraming: run.template_framing ?? "",
    Status: run.status,
    AttackType: run.attack_type,
    MaxConcurrent: run.max_concurrent,
    CreatedAt: run.created_at,
    // Entries: the requests the run sent that are still in the project.
    // FailedAttempts: those it built from its payloads but didn't send.
    Progress: {
      Entries: run.progress?.entries ?? 0,
      FailedAttempts: run.progress?.failed_attempts ?? 0,
    },
  };
}

/**
 * Which URLs a run would request are out of scope, from GET
 * /armory/run/{id}/scope or the `scope` of POST /armory/run/validate, or null
 * from a Marasi older than 9d4fa53, which sends none. It counts distinct URLs
 * without their query. Unless `complete`, `reason` says why the rest weren't
 * checked, so 0 out of scope doesn't mean that all are in. The counts are the
 * rules' answer even with scope switched off (`enabled` false).
 */
export function toRunScope(scope) {
  if (!scope) return null;
  return {
    enabled: scope.scope_enabled === true,
    complete: scope.complete === true,
    reason: scope.incomplete_reason ?? "",
    checked: scope.checked_urls ?? 0,
    outOfScope: scope.out_of_scope?.count ?? 0,
    examples: (scope.out_of_scope?.examples ?? []).map(({ url, rule }) => ({ url, rule: rule ? toScopeRule(rule) : null })),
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

  // One GET /traffic page; Limit over the service's cap reads several.
  async function queryPage(query, req) {
    const page = await readTraffic(client, { ...req, Query: query, OrderBy: req.OrderBy || "requested_at" }, null);
    if (page.QueryError) throw new Error(page.QueryError.Message);
    return {
      Items: page.Items,
      NextCursor: page.NextCursor,
      AsOf: page.AsOf,
      IndexComplete: page.IndexComplete,
    };
  }

  return {
    async GetArmoryTemplates() {
      const summaries = await templateSummaries();
      return Promise.all(summaries.map(async (t) => toTemplate(await client.get(templatePath(t.id)))));
    },
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),
    CreateArmoryTemplate: async (name, description, rawTemplate) =>
      toTemplate(await client.post("/armory/template", { name, description, raw_template: rawTemplate })),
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
    // Refuses a run that can't start, and answers its scope (toRunScope),
    // which can take Marasi a second for a large run; `signal` stops it.
    // Message-form templates carry their `framing` ("grpc", "grpc-web" or
    // "connect"); it is omitted when empty so raw templates stay unchanged.
    async ValidateArmoryRun(rawTemplate, attackType, useHTTPS, wordlists, maxConcurrent, { signal, framing = "" } = {}) {
      const body = {
        raw_template: rawTemplate,
        attack_type: attackType,
        use_https: useHTTPS,
        wordlists,
        max_concurrent: maxConcurrent,
      };
      if (framing) body.framing = framing;
      const answer = await client.post("/armory/run/validate", body, undefined, { signal });
      return toRunScope(answer?.scope);
    },
    // A made run's scope, by its own copy of the template. Null, too, from a
    // Marasi without the route.
    async GetArmoryRunScope(id) {
      try {
        return toRunScope(await client.get(`${runPath(id)}/scope`));
      } catch (err) {
        if (err?.status === 404) return null;
        throw err;
      }
    },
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
