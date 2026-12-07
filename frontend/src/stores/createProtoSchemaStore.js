// Settings → Protobuf Schemas: the open project's protobuf schemas
// (GLOSSARY), each with its services, methods and message types. Settings
// calls load() when it shows the section; after that, proto.schema.changed
// (onSchemaChanged) reads the list again, so a schema the CLI or another
// client adds or deletes shows without reopening it. Backend calls go
// through the injected `api` (protoSchemaApi.js), so tests run on a fake.
//
// Every read and action binds the connection generation first and drops an
// answer a connection switch (or clear()) superseded. Reloads collapse: one
// asked for while one runs runs once after it, and an action's own
// proto.schema.changed event doesn't read the list a second time.
//
// Coverage: every read also reads GET /traffic/count/by-path (the gRPC,
// gRPC-Web and Connect pairs by origin and method path, with the Ledger's
// content-type exclusion, so it counts what the Ledger lists) and derives the origin cards from it and the
// schemas (coverageOf). A method's schema is the one with a method of exactly
// its path; reflection lookups, empty paths and host-less origins are left
// out. streamed_pair.started with a gRPC request framing (onStreamStarted)
// re-reads the counts alone, debounced. A Marasi without the route gives
// coverageStatus "unsupported" and keeps the schemas.
//
// State:
//   status: "loading" | "ready" | "no-project" | "unsupported" | "error"
//   schemas: [{ name, source: "proto" | "descriptor-set" | "reflection",
//               origin, addedAt, methodCount,
//               services: [{ name, methods: [{ name, path, input, output,
//                                              clientStreaming, serverStreaming }] }],
//               messages: [string] }]
//   coverageStatus: "loading" | "ready" | "unsupported" | "error"
//   coverage: { covered, total,
//               origins: [{ origin, methods: [{ path, calls, schema: name | null }],
//                           missing }] } | null   (coverageStatus "ready")
//   coverageError: { code, message } | null    (coverageStatus "error")
//   unusedSchemas: [name]             schemas no listed method matches
//   error: { code, message } | null   (status "error")
//   pending: { [key]: true }          an action under way, by its key
//   errors: { [key]: { code, message } }  an action's refusal, by its key
//
// An action's key is the schema name for remove(), ADD_KEY ("add") for
// the add pane's addFiles(), addDescriptor() and fetch(), and the origin for
// an origin card's fetchForOrigin() and addFilesForOrigin().
import { writable } from "svelte/store";
import { isSuperseded } from "../lib/service/errors.js";
import { GRPC_FRAMINGS } from "./protoSchemaApi.js";

const NO_PROJECT = "no project is open";
/** The key the add pane's actions keep their pending state and refusal under. */
export const ADD_KEY = "add";
// How long an action waits for its own proto.schema.changed before a late
// one counts as another client's change.
const OWN_EVENT_WINDOW_MS = 5000;
// How long a burst of gRPC streams starting waits before the counts re-read.
const RECOUNT_DELAY_MS = 1000;

/** A protobuf schema's detail as the store keeps it. */
export function schemaOf(detail) {
  return {
    name: detail.name,
    source: detail.source,
    origin: detail.origin ?? "",
    addedAt: detail.added_at,
    methodCount: detail.method_count ?? 0,
    services: (detail.services ?? []).map((service) => ({
      name: service.name,
      methods: (service.methods ?? []).map((method) => ({
        name: method.name,
        path: method.path,
        input: method.input,
        output: method.output,
        clientStreaming: Boolean(method.client_streaming),
        serverStreaming: Boolean(method.server_streaming),
      })),
    })),
    messages: detail.messages ?? [],
  };
}

/** A method's call type: "unary", "server stream", "client stream" or "bidi". */
export function callType({ clientStreaming, serverStreaming }) {
  if (clientStreaming && serverStreaming) return "bidi";
  if (serverStreaming) return "server stream";
  if (clientStreaming) return "client stream";
  return "unary";
}

/** How a schema was added, as the section names it. */
export const SOURCE_LABELS = {
  proto: ".proto files",
  "descriptor-set": "Descriptor set",
  reflection: "Reflection",
};

// The name Marasi gives a fetch without one: the origin's host, no port.
function hostOf(origin) {
  try {
    return new URL(origin).hostname;
  } catch {
    return origin;
  }
}

/** The toast for an add's `{ name, change }`: "Added <name>" or "Replaced <name>". */
export function addedText({ name, change }) {
  return `${change === "replaced" ? "Replaced" : "Added"} ${name}`;
}

// Marasi's own reflection lookups, which no schema is for.
const REFLECTION_PATHS = ["/grpc.reflection.v1.ServerReflection/", "/grpc.reflection.v1alpha.ServerReflection/"];

// Whether a by-path item can name a method: it has a path, a host, and isn't
// a reflection lookup.
function isMethod({ origin, path }) {
  if (!path || REFLECTION_PATHS.some((prefix) => path.startsWith(prefix))) return false;
  const host = String(origin ?? "").split("://")[1];
  return Boolean(host);
}

/**
 * Coverage from the by-path counts and the schemas: one card per origin, in
 * the order Marasi counted them, each method with its calls and the schema
 * whose method path equals it exactly (or null).
 */
export function coverageOf(schemas, items) {
  const owners = new Map();
  for (const schema of schemas) {
    for (const service of schema.services) {
      for (const method of service.methods) if (!owners.has(method.path)) owners.set(method.path, schema.name);
    }
  }
  const origins = new Map();
  for (const { origin, path, count } of items.filter(isMethod)) {
    let card = origins.get(origin);
    if (!card) origins.set(origin, (card = { origin, methods: [], missing: 0 }));
    const owner = owners.get(path) ?? null;
    card.methods.push({ path, calls: count, schema: owner });
    if (!owner) card.missing++;
  }
  const cards = [...origins.values()];
  const methods = cards.flatMap((card) => card.methods);
  return {
    covered: methods.filter((m) => m.schema).length,
    total: methods.length,
    origins: cards,
  };
}

/** The names of the schemas no method in `coverage` matches, in list order. */
export function unusedOf(schemas, coverage) {
  const used = new Set(coverage.origins.flatMap((card) => card.methods.map((m) => m.schema)));
  return schemas.filter((schema) => !used.has(schema.name)).map((schema) => schema.name);
}

const isNotFound = (err) => err?.status === 404;
// The app's own wording for a refusal, by code; any other shows Marasi's
// message as is.
const REFUSAL_TEXT = {
  no_reflection_service: "This origin has no reflection service. Try .proto files.",
};
const refusal = (err) => {
  const code = err?.code ?? "error";
  return {
    code,
    message:
      REFUSAL_TEXT[code] ??
      ((typeof err?.body?.message === "string" && err.body.message) || String(err?.message ?? err)),
  };
};

export function createProtoSchemaStore(api, { recountDelayMs = RECOUNT_DELAY_MS } = {}) {
  const initial = () => ({
    status: "loading",
    schemas: [],
    coverageStatus: "loading",
    coverage: null,
    coverageError: null,
    unusedSchemas: [],
    error: null,
    pending: {},
    errors: {},
  });
  const store = writable(initial());

  // Bumped by clear(), so a read from the last project drops its answer.
  let scope = 0;
  // Whether Settings has asked for the list since the last clear().
  let shown = false;
  // The read under way, and whether another was asked for while it ran.
  let running = null;
  let again = false;
  // Actions waiting for their own proto.schema.changed, by schema name.
  const own = new Map();

  // The by-path counts as last read, or null when unknown.
  let counts = null;

  // Binds the connection generation for a read or action: `live()` is false
  // once a connection switch or clear() superseded it, `inScope()` once
  // clear() did.
  function bound() {
    const mine = scope;
    const link = api.bind();
    const inScope = () => mine === scope;
    return { link, inScope, live: () => inScope() && link.live() };
  }

  // The state with coverage derived from its schemas and the counts.
  function withCoverage(state) {
    if (!counts) return state;
    const coverage = coverageOf(state.schemas, counts);
    return {
      ...state,
      coverageStatus: "ready",
      coverage,
      coverageError: null,
      unusedSchemas: unusedOf(state.schemas, coverage),
    };
  }

  async function read() {
    const { link, live } = bound();
    // Coverage needs both: the counts read beside the schemas.
    const counting = countsRead(link, live);
    try {
      const items = await api.list(link);
      const details = await Promise.all(
        items.map((item) =>
          api.read(item.name, link).catch((err) => {
            // Deleted between the list and its detail.
            if (isNotFound(err)) return null;
            throw err;
          }),
        ),
      );
      if (!live()) return;
      store.update((state) =>
        withCoverage({
          ...state,
          status: "ready",
          error: null,
          schemas: details.filter(Boolean).map(schemaOf),
        }),
      );
    } catch (err) {
      if (!live() || isSuperseded(err)) return;
      if (isNotFound(err)) {
        const status = err?.body?.message === NO_PROJECT ? "no-project" : "unsupported";
        store.update((state) => ({ ...state, status, error: null, schemas: [] }));
        return;
      }
      store.update((state) => ({ ...state, status: "error", error: refusal(err), schemas: [] }));
    } finally {
      await counting;
    }
  }

  // Reads the by-path counts, and derives coverage from them.
  // Bumped by each count, so an older answer doesn't overwrite a newer one.
  let countSeq = 0;
  // The count under way, for settled().
  let counting = null;
  // The debounced re-read a gRPC stream starting set.
  let recountTimer = null;

  function countsRead(link, live) {
    const seq = ++countSeq;
    const current = () => seq === countSeq && live();
    const run = countOnce(link, current);
    counting = run;
    run.finally(() => counting === run && (counting = null));
    return run;
  }

  async function countOnce(link, live) {
    try {
      const items = await api.countByPath(link);
      if (!live()) return;
      counts = items;
      store.update(withCoverage);
    } catch (err) {
      if (!live() || isSuperseded(err)) return;
      counts = null;
      store.update((state) => ({
        ...state,
        coverageStatus: isNotFound(err) ? "unsupported" : "error",
        coverageError: isNotFound(err) ? null : refusal(err),
        coverage: null,
        unusedSchemas: [],
      }));
    }
  }

  // Re-reads the counts alone, for the scope and connection of now.
  function recount() {
    const { link, live } = bound();
    return countsRead(link, live);
  }

  // Reads the list, or once more after the read under way.
  function reload() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await read();
        } while (again);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  function setKey(field, key, value) {
    store.update((state) => {
      const next = { ...state[field] };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return { ...state, [field]: next };
    });
  }

  // Runs an action keyed `key` against `name`: pending while it runs, its
  // refusal kept on the key, and one reload after it (or after its own
  // event, whichever comes first). Resolves to the answer, or null.
  async function act(key, name, call) {
    const { link, live, inScope } = bound();
    const mark = { seen: false, reloaded: false, timer: null };
    own.set(name, mark);
    setKey("pending", key, true);
    setKey("errors", key, undefined);
    try {
      const answer = await call(link);
      if (!live()) return null;
      if (!mark.seen) {
        mark.reloaded = true;
        mark.timer = setTimeout(() => own.get(name) === mark && own.delete(name), OWN_EVENT_WINDOW_MS);
        mark.timer?.unref?.();
        await reload();
      } else if (own.get(name) === mark) {
        own.delete(name);
      }
      return answer;
    } catch (err) {
      if (own.get(name) === mark) own.delete(name);
      if (!live() || isSuperseded(err)) return null;
      setKey("errors", key, refusal(err));
      return null;
    } finally {
      if (inScope()) setKey("pending", key, undefined);
    }
  }

  // An add or fetch: the schema's name and whether it was "added" or
  // "replaced", or null when it was refused or superseded.
  async function added(key, name, call) {
    const answer = await act(key, name, call);
    return answer && { name: answer.name, change: answer.change };
  }

  return {
    subscribe: store.subscribe,

    /** Reads the list and each schema's detail; Settings calls it when it shows the section. */
    load() {
      shown = true;
      return reload();
    },

    /** Reads the list again if Settings has shown it, as after a stream reset. */
    refresh() {
      return shown ? reload() : Promise.resolve();
    },

    /** Stops background gRPC coverage recounts when Settings → Protobuf Schemas closes. */
    leave() {
      shown = false;
      clearTimeout(recountTimer);
      recountTimer = null;
    },

    /** proto.schema.changed `{ name, change }`: reads the list again once it has been shown. */
    onSchemaChanged({ name } = {}) {
      if (!shown) return Promise.resolve();
      const mark = own.get(name);
      if (mark) {
        if (mark.reloaded) {
          clearTimeout(mark.timer);
          own.delete(name);
          return Promise.resolve();
        }
        mark.seen = true;
      }
      return reload();
    },

    /**
     * streamed_pair.started `{ pair_id, streamed }`: a gRPC, gRPC-Web or
     * Connect request re-reads the by-path counts (not the schemas), once
     * per burst, so a newly called method shows without reopening.
     */
    onStreamStarted({ streamed } = {}) {
      if (!shown || !GRPC_FRAMINGS.includes(streamed?.request?.framing)) return;
      if (recountTimer) return;
      recountTimer = setTimeout(() => {
        recountTimer = null;
        recount();
      }, recountDelayMs);
      recountTimer?.unref?.();
    },

    /** Deletes the schema `name`; resolves to whether it went. */
    async remove(name) {
      const answer = await act(name, name, (link) => api.remove(name, link));
      return answer !== null;
    },

    /**
     * Adds .proto files ([{ path, content }], compiled together) as the
     * schema `name`, from the add pane. Resolves to { name, change } or null.
     */
    addFiles(name, files) {
      return added(ADD_KEY, name, (link) => api.add({ name, files }, link));
    },

    /** Adds a descriptor set (base64) as the schema `name`, from the add pane. */
    addDescriptor(name, base64) {
      return added(ADD_KEY, name, (link) => api.add({ name, descriptor_set: base64 }, link));
    },

    /**
     * Fetches a schema from `origin`'s reflection service, from the add pane.
     * `name` is optional (Marasi names it after the origin's host), and each
     * of `headers` is a "Name: value" line; blank ones are dropped.
     */
    fetch(origin, name = "", headers = []) {
      const body = { origin: origin.trim() };
      if (name.trim()) body.name = name.trim();
      const lines = headers.map((line) => line.trim()).filter(Boolean);
      if (lines.length) body.headers = lines;
      return added(ADD_KEY, body.name ?? hostOf(body.origin), (link) => api.fetch(body, link));
    },

    /**
     * Fetch by reflection on an origin card: sends only the origin, so
     * Marasi names the schema after its host. Keyed by the origin.
     */
    fetchForOrigin(origin) {
      return added(origin, hostOf(origin), (link) => api.fetch({ origin }, link));
    },

    /**
     * .proto files on an origin card: adds them as a schema named after the
     * origin's host, without its port. Keyed by the origin.
     */
    addFilesForOrigin(origin, files) {
      const name = hostOf(origin);
      return added(origin, name, (link) => api.add({ name, files }, link));
    },

    /** Forgets the refusal kept on `key`, as when the add pane opens again. */
    dismiss(key) {
      setKey("errors", key, undefined);
    },

    /** Forgets the last project's schemas and drops reads still under way. */
    clear() {
      scope++;
      clearTimeout(recountTimer);
      recountTimer = null;
      counts = null;
      shown = false;
      again = false;
      running = null;
      for (const mark of own.values()) clearTimeout(mark.timer);
      own.clear();
      store.set(initial());
    },

    /** Waits until no read is under way. */
    async settled() {
      while (running || counting) await (running ?? counting);
    },
  };
}
