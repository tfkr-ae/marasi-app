// Keeps the persisted stores of the interfaces open here (`marasi.store`) in
// their extension's Documents: one of the kind STORE_KIND for each store, with
// the store's name, and its value as the body. An interface hands over each
// change at once (lib/extensions/interface/parts/stores.js), so what isn't
// saved yet is here, not in a frame that may be gone.
import { get } from "svelte/store";
import { STORE_KIND } from "../lib/extensions/interface/parts/documents.js";
import { refuse, toAnswer } from "../lib/extensions/interface/refusal.js";
import { send } from "../lib/extensions/interface/request.js";

/** The least time between two writes of one store. */
const WRITE_MS = 300;
/** The longest a project change waits for the last writes. */
const LEAVE_MS = 1000;
/** As many as Marasi lists at once. */
const PAGE = 500;
// Refused before anything was done, and the tokens read again since.
const STALE = new Set(["project_changed", "extension_changed"]);

/** What reads and writes `name`'s Document for `mount`, also once its bridge has closed. */
function documentOf(mount, name) {
  const { extensions } = mount.app;
  // An uninstalled extension's data may have been deleted with it.
  const owner = {
    call: (what, request) =>
      mount.call(what, (link, tokens) => {
        if (!get(extensions).installed.some(({ id }) => id === mount.id)) throw refuse("closed", "The extension was removed");
        return request(link, tokens);
      }),
  };
  const path = `/documents/extension/${mount.id}`;
  const request = async (...args) => {
    try {
      return await send(owner, ...args);
    } catch (err) {
      if (!STALE.has(err?.code)) throw err;
      return send(owner, ...args);
    }
  };
  const orNull = (err) => {
    if (err?.code !== "not_found") throw err;
    return null;
  };
  // Lua can make another of the same name, and so can two clients at once.
  // All agree on the first one made, whose id is the lowest.
  async function find() {
    let first = null;
    let cursor;
    do {
      const { items, next_cursor } = await request("GET", path, { query: { kind: STORE_KIND, limit: PAGE, cursor } });
      for (const doc of items) if (doc.name === name && (!first || doc.id < first.id)) first = doc;
      cursor = next_cursor ?? undefined;
    } while (cursor);
    return first;
  }
  const update = (id, body) => request("PUT", `${path}/${id}`, { body: { body } }).catch(orNull);
  return {
    find,
    read: (id) => request("GET", `${path}/${id}`).catch(orNull),
    /** Saves `body` over `doc`, null for none known. Resolves to the Document it is in. */
    async write(doc, body) {
      const updated = doc && (await update(doc.id, body));
      if (updated) return updated;
      const made = await request("POST", path, { body: { kind: STORE_KIND, name, body } });
      const first = await find();
      if (!first || first.id === made.id) return made;
      const saved = await update(first.id, body);
      if (!saved) return made;
      await request("DELETE", `${path}/${made.id}`).catch(orNull);
      return saved;
    },
  };
}

/**
 * One store. `tell(change)` hears, with `seen`, the number of the last change
 * the interface made:
 *
 * - `{found, value}`: it changed elsewhere. `found` is false once it isn't saved any more.
 * - `{error}`: why it couldn't be read or saved, as `{code, message}`, or null once it was saved.
 */
function keepStore(document, { tell, timers, after }) {
  // The Document as last read or written, null for none.
  let doc = null;
  let loaded = false;
  // Something changed elsewhere, or may have.
  let stale = true;
  // The interface's value while it isn't saved, and whether saving it failed:
  // then it waits for a next change, or the connection.
  let unsaved = null;
  let failed = false;
  let seen = 0;
  let written = -Infinity;
  let hurry = false;
  let timer = null;
  let working = null;
  let open;
  const opened = new Promise((resolve) => (open = resolve));

  async function refresh() {
    const found = await document.find();
    const now = found && (found.id !== doc?.id || found.revision > doc.revision);
    // What isn't saved yet is the later one.
    if (loaded && (unsaved || (found && !now) || (!found && !doc))) {
      doc = found ?? null;
      return;
    }
    const read = found && (await document.read(found.id));
    // It went in between, which is another change.
    if (found && !read) return refresh();
    doc = read;
    if (loaded && unsaved) return;
    const value = { found: Boolean(read), value: read ? read.body : null };
    if (loaded) tell({ seen, ...value });
    else open(value);
    loaded = true;
  }

  async function save() {
    const change = unsaved;
    written = Date.now();
    try {
      const { id, revision } = await document.write(doc, change.value);
      doc = { id, revision };
      if (unsaved === change) unsaved = null;
      tell({ seen: change.seen, error: null });
    } catch (err) {
      failed = unsaved === change;
      tell({ seen: change.seen, error: toAnswer(err) });
    }
  }

  async function work() {
    await after;
    for (;;) {
      if (stale) {
        stale = false;
        try {
          await refresh();
        } catch (err) {
          stale = true;
          failed = Boolean(unsaved);
          if (!loaded || unsaved) tell({ seen, error: toAnswer(err) });
          break;
        }
      } else if (unsaved && !failed) {
        // Never longer, whatever becomes of the clock.
        const left = hurry ? 0 : Math.min(written + WRITE_MS - Date.now(), WRITE_MS);
        if (left > 0) {
          timer = timers.setTimeout(run, left);
          break;
        }
        await save();
      } else break;
    }
    hurry = false;
    working = null;
  }
  function run() {
    timers.clearTimeout(timer);
    timer = null;
    return (working ??= work());
  }
  run();

  return {
    /** Resolves to `{found, value}` once it was read. */
    opened,
    set(value, at) {
      unsaved = { value, seen: at };
      seen = at;
      failed = false;
      run();
    },
    /** Marasi told of a change to one of the extension's stores. */
    heard({ id, name: of, revision = Infinity }, name) {
      if (id === doc?.id ? revision <= doc.revision : of !== name) return;
      stale = true;
      run();
    },
    /** Events may have been missed, or the connection is back. */
    retry() {
      stale = true;
      failed = false;
      run();
    },
    /** Saves what isn't saved. Resolves once that is done, or refused. */
    async flush() {
      if (!unsaved) return;
      hurry = true;
      failed = false;
      await run();
    },
  };
}

export function createInterfaceStores({ timers = globalThis } = {}) {
  // The open ones and those still saving, by extension and name.
  const kept = new Map();
  /** Saves every store's last change now. */
  const flush = () => Promise.all([...kept.values()].map((entry) => entry.closed ?? entry.flush()));

  return {
    /** Keeps the store `name` of the interface of `mount`. `tell` is keepStore's. */
    open(mount, name, tell) {
      const key = `${mount.id}\n${name}`;
      const last = kept.get(key);
      const store = keepStore(documentOf(mount, name), { tell, timers, after: last?.closed });
      const { service } = mount.app;
      const mine = (event) => event.owner_type === "extension" && event.owner_id === mount.id && event.kind === STORE_KIND;
      const stops = [
        ...["created", "updated", "deleted"].map((event) => service.on(`document.${event}`, (doc) => mine(doc) && store.heard(doc, name))),
        service.on("stream.open", store.retry),
      ];
      const entry = {
        flush: () => Promise.all([last?.closed, store.flush()]),
        closed: null,
        // Saves what is here now, and what came on the way until `drained`.
        close(drained) {
          for (const stop of stops) stop();
          entry.closed = Promise.all([store.flush(), drained]).then(store.flush).finally(() => kept.get(key) === entry && kept.delete(key));
        },
      };
      kept.set(key, entry);
      return { opened: store.opened, set: store.set, close: entry.close };
    },
    flush,
    /** The same, but a service that doesn't answer holds nobody up. */
    async saveBeforeLeaving() {
      let timer;
      await Promise.race([flush(), new Promise((resolve) => (timer = timers.setTimeout(resolve, LEAVE_MS)))]);
      timers.clearTimeout(timer);
    },
  };
}
