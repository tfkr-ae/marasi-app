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
// State:
//   status: "loading" | "ready" | "no-project" | "unsupported" | "error"
//   schemas: [{ name, source: "proto" | "descriptor-set" | "reflection",
//               origin, addedAt, methodCount,
//               services: [{ name, methods: [{ name, path, input, output,
//                                              clientStreaming, serverStreaming }] }],
//               messages: [string] }]
//   error: { code, message } | null   (status "error")
//   pending: { [key]: true }          an action under way, by its key
//   errors: { [key]: { code, message } }  an action's refusal, by its key
//
// An action's key is the schema name for remove(); the add and fetch
// actions (later tickets) key by origin or the add pane.
import { writable } from "svelte/store";
import { isSuperseded } from "../lib/service/errors.js";

const NO_PROJECT = "no project is open";
// How long an action waits for its own proto.schema.changed before a late
// one counts as another client's change.
const OWN_EVENT_WINDOW_MS = 5000;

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

const isNotFound = (err) => err?.status === 404;
const refusal = (err) => ({
  code: err?.code ?? "error",
  message: (typeof err?.body?.message === "string" && err.body.message) || String(err?.message ?? err),
});

export function createProtoSchemaStore(api) {
  const initial = () => ({
    status: "loading",
    schemas: [],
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

  async function read() {
    const mine = scope;
    const link = api.bind();
    const live = () => mine === scope && link.live();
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
      store.update((state) => ({
        ...state,
        status: "ready",
        error: null,
        schemas: details.filter(Boolean).map(schemaOf),
      }));
    } catch (err) {
      if (!live() || isSuperseded(err)) return;
      if (isNotFound(err)) {
        const status = err?.body?.message === NO_PROJECT ? "no-project" : "unsupported";
        store.update((state) => ({ ...state, status, error: null, schemas: [] }));
        return;
      }
      store.update((state) => ({ ...state, status: "error", error: refusal(err), schemas: [] }));
    }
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
    const mine = scope;
    const link = api.bind();
    const live = () => mine === scope && link.live();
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
      if (mine === scope) setKey("pending", key, undefined);
    }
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

    /** Deletes the schema `name`; resolves to whether it went. */
    async remove(name) {
      const answer = await act(name, name, (link) => api.remove(name, link));
      return answer !== null;
    },

    /** Forgets the last project's schemas and drops reads still under way. */
    clear() {
      scope++;
      shown = false;
      again = false;
      running = null;
      for (const mark of own.values()) clearTimeout(mark.timer);
      own.clear();
      store.set(initial());
    },

    /** Waits until no read is under way. */
    async settled() {
      while (running) await running;
    },
  };
}
