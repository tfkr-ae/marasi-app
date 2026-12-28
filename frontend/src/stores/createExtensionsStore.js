// The open project's extensions: what is installed, the tokens a call to one
// carries, and everything the Extensions page shows of the selected one. It
// takes its api as an argument (extensionsApi.js builds it), so node --test
// runs it with a fake service client.
//
// Every write goes through `call` or `change`, which send the Project token
// and the extension's Extension token. A refusal because either changed reads
// the extensions again, then rejects, so the next try goes to what is there.
//
// Events, answers and reads can land in any order. The service publishes its
// events in order, so the newest event of an extension wins over any read or
// write that was already out when it came (`changes`).
//
// The selected extension's details, saved data and logs are read only while a
// page watches (`watch`).
import { derived, get, writable } from "svelte/store";
import { latestRequest } from "../lib/latestRequest.js";
import { isSuperseded, ServiceError, superseded } from "../lib/service/errors.js";
import { declaredSettings, nonDefault } from "../lib/extensions/settings.js";
import { keyPath, settingsWrite, toDetails, toDocument, toExtension, toLine } from "./extensionsApi.js";

/** As many log lines as Marasi keeps of an extension. */
const MAX_LINES = 500;
/** A burst of Document changes reads once this long after its first. */
const DOCUMENT_SETTLE_MS = 300;
/** How often a read starts over when the project keeps changing under it. */
const READ_TRIES = 3;

// Refusals that mean the extensions aren't what the app shows any more.
const STALE = new Set(["project_changed", "extension_changed", "extension_removed", "extension_untrusted", "extension_already_installed", "extension_not_removed", "not_found"]);

/** Whether a refused call read the extensions again: what it was for has changed. */
export const isStale = (err) => STALE.has(err?.code);

// Refusals that mean another client saved the settings since they were read.
const CONFLICTS = new Set(["revision_conflict", "extension_settings_exist"]);

const byName = (a, b) => a.name.localeCompare(b.name) || a.packageId.localeCompare(b.packageId) || a.id.localeCompare(b.id);
const isInstalled = (extension) => extension.status !== "removed";
const lineKey = (line) => `${line.time}\n${line.source}\n${line.text}`;

// `lines` then those of `more` they don't hold, the newest MAX_LINES.
function joined(lines, more) {
  const held = new Set(lines.map(lineKey));
  const added = more.filter((line) => !held.has(lineKey(line)));
  return added.length || lines.length > MAX_LINES ? [...lines, ...added].slice(-MAX_LINES) : lines;
}

export function createExtensionsStore(api, timers = globalThis) {
  const initial = () => ({
    loaded: false,
    // The project the extensions were read from: `{path, token}`.
    project: null,
    // Every installation, the removed ones that left data behind too.
    all: [],
    // The extension picked in the dock; the first one stands in for none.
    selectedId: null,
    tab: "overview",
    // What the dock lists: "project", or "library" (createExtensionLibrary.js).
    place: "project",
    // Read for `id`: another selection shows none of it.
    details: null,
    saved: null,
    logs: null,
  });
  const store = writable(initial());
  const update = (fields) => store.update((state) => ({ ...state, ...fields }));

  const installedOf = (state) => state.all.filter(isInstalled);
  const selectedOf = (state) => {
    const installed = installedOf(state);
    return installed.find((e) => e.id === state.selectedId) ?? installed[0] ?? null;
  };

  // Bumped by clear: what was out for the last project changes nothing.
  let generation = 0;
  // Counts the changes seen, with the newest one of each extension.
  let seen = 0;
  let changes = new Map();
  // Whether a project was opened since takeWaiting was last asked.
  let opened = false;
  let watchers = 0;
  let documentTimer = null;
  const reads = { list: latestRequest(), details: latestRequest(), saved: latestRequest(), logs: latestRequest() };
  // Live lines since the log read that is out began.
  let arrived = [];

  function put(extension) {
    store.update((state) => ({ ...state, all: [...state.all.filter((e) => e.id !== extension.id), extension].sort(byName) }));
  }

  function noted(extension) {
    changes.set(extension.id, { at: ++seen, extension });
    put(extension);
  }

  // Reads the project and its extensions. The read carries the token it was
  // given, so the list and the token always belong together. With `same`, a
  // service that has another project open changes nothing: the project store
  // loads that one.
  async function read({ same = false } = {}) {
    const run = generation;
    const latest = reads.list.start();
    const live = () => run === generation && latest();
    const link = api.bind();
    for (let tries = 1; ; tries++) {
      const since = seen;
      try {
        const project = await api.project(link);
        if (!live()) return;
        const { project: shown } = get(store);
        if (same && shown && shown.path !== project.path) return;
        const list = await api.list(link, { project: project.token });
        if (!live()) return;
        const newer = [...changes.values()].filter(({ at }) => at > since).map(({ extension }) => extension);
        const kept = list.filter((e) => !newer.some((n) => n.id === e.id));
        update({ loaded: true, project, all: [...kept, ...newer].sort(byName) });
        break;
      } catch (err) {
        if (!live() || isSuperseded(err)) return;
        if (err?.code !== "project_changed" || tries >= READ_TRIES) throw err;
      }
    }
    await follow();
  }

  // Reads one part of the selected extension into `key`, as `{id, value}`. A
  // failure keeps what is shown.
  async function readPart(key, id, load, take = (value) => value) {
    const run = generation;
    const latest = reads[key].start();
    try {
      const value = await load(api.bind(), { project: get(store).project?.token }, id);
      if (run === generation && latest()) update({ [key]: { id, value: take(value) } });
    } catch (err) {
      if (run === generation && latest() && !isSuperseded(err) && !isStale(err)) console.error(`Reading an extension's ${key} failed:`, err);
    }
  }

  const watched = () => (watchers > 0 ? (selectedOf(get(store))?.id ?? null) : null);
  // The settings Document is read first: a change between the two reads then
  // refuses the next write, instead of being overwritten by it.
  const readDetails = (id) =>
    readPart("details", id, async (link, tokens) => {
      const settingsDocument = await api.settingsDocument(link, tokens, id);
      return { ...(await api.details(link, tokens, id)), settingsDocument };
    });
  // Puts what a write saved into the details read for `id`. A read already
  // out may not hold it, so it changes nothing.
  function putDetails(id, change) {
    const { details } = get(store);
    if (details?.id !== id) return;
    reads.details.start();
    update({ details: { id, value: { ...details.value, ...change(details.value) } } });
  }
  const readSaved = (id) => readPart("saved", id, api.saved);
  async function readLogs() {
    const id = watched();
    if (!id) return;
    arrived = [];
    await readPart("logs", id, api.logs, (lines) => joined(lines, arrived.filter((l) => l.id === id).map(toLine)));
  }
  async function follow() {
    const id = watched();
    if (id) await Promise.all([readDetails(id), readSaved(id), readLogs()]);
  }

  // Runs `send` bound to this project and connection, and rejects as
  // superseded once the app has left either.
  async function bound(what, send) {
    const run = generation;
    const link = api.bind();
    const left = () => superseded(what);
    try {
      if (!get(store).project) await read();
      if (run !== generation) throw left();
      const answer = await send(link);
      if (run !== generation) throw left();
      return answer;
    } catch (err) {
      if (run !== generation) throw left();
      if (isStale(err)) await read({ same: true }).catch((e) => console.error("Reading the extensions again failed:", e));
      throw err;
    }
  }

  // Calls `method path` with the Project token, and `id`'s Extension token
  // while it has one. `id` is null for a call about no installed extension.
  // `onAnswer` runs once it is answered or refused, before a refusal reads
  // the extensions again.
  const call = (id, method, path, { onAnswer = () => {}, ...options } = {}) =>
    bound(`${method} ${path}`, (link) => {
      const { project, all } = get(store);
      return api.call(link, { project: project?.token, extension: all.find((e) => e.id === id)?.token }, method, path, options).finally(onAnswer);
    });

  // A call the service answers with the installation, which then shows.
  async function change(id, method, path, options) {
    const since = seen;
    const answer = await call(id, method, path, options);
    const extension = toExtension(answer);
    if (!(changes.get(extension.id)?.at > since)) {
      put(extension);
      if (extension.id === watched()) follow();
    }
    const savedKeys = await bound("reading an extension's saved keys", (link) => api.savedKeys(link, { project: get(store).project?.token }, answer));
    return { ...extension, ...toDetails(answer), savedKeys };
  }

  // Saves one setting over the ones shown. Those at their default are left
  // out, which is how Marasi resets one.
  async function writeSetting(id, key, value) {
    const shown = () => (get(store).details?.id === id ? get(store).details.value : null);
    if (!shown()) await readDetails(id);
    const details = shown();
    if (!details) throw new Error("The extension's settings couldn't be read");
    const settings = { ...details.settings, [key]: value };
    const { method, path, options } = settingsWrite(id, details.settingsDocument, nonDefault(declaredSettings(details), settings));
    try {
      const doc = await call(id, method, path, options);
      putDetails(id, (now) => ({ settings: { ...now.settings, [key]: value }, settingsDocument: toDocument(doc) }));
    } catch (err) {
      // With the extension still there, not_found is about the Document.
      const gone = err?.code === "not_found" && installedOf(get(store)).some((e) => e.id === id);
      if (!gone && !CONFLICTS.has(err?.code)) throw err;
      await readDetails(id);
      throw new ServiceError(`${method} ${path}: revision_conflict: another client changed the settings`, { status: err.status, code: "revision_conflict", ids: [] });
    }
  }
  // One at a time: each is written over the revision the one before it made.
  let saving = Promise.resolve();
  function saveSetting(id, key, value) {
    const run = generation;
    const saved = saving.then(() => {
      if (run !== generation) throw superseded("saving a setting");
      return writeSetting(id, key, value);
    });
    saving = saved.catch(() => {});
    return saved;
  }

  const details = (id) => bound("reading an extension", (link) => api.details(link, { project: get(store).project?.token }, id));

  const isWaiting = (extension) => extension.status === "untrusted";

  const view = derived(store, (state) => {
    const selected = selectedOf(state);
    const part = (key) => (selected && state[key]?.id === selected.id ? state[key].value : null);
    const details = part("details");
    const installed = installedOf(state);
    return {
      loaded: state.loaded,
      /** The project they were read from, `{path, token}`, or null. */
      project: state.project,
      /** The project's extensions, by name. */
      installed,
      /** Those that wait for approval. */
      waiting: installed.filter(isWaiting),
      /** Removed extensions whose saved data the project keeps. */
      kept: state.all.filter((e) => !isInstalled(e)),
      /** The selected extension with toDetails' fields and `savedKeys` once read, or null with none installed. */
      selected: selected && details ? { ...toDetails({}), ...details, ...selected } : selected,
      tab: state.tab,
      place: state.place,
      /** Its `{documents, bytes, settings}` and log lines, null until read. */
      saved: part("saved"),
      logs: part("logs"),
    };
  });

  return {
    subscribe: view.subscribe,
    async load() {
      const run = generation;
      await read();
      if (run === generation) opened = true;
    },
    /** Reads everything again in place, keeping the selection and the tab. */
    resync: () => read(),
    /** Reads the extensions again, such as after a change that publishes no event. */
    reload: () => read({ same: true }),
    /** Forgets the project. */
    clear() {
      generation++;
      opened = false;
      changes = new Map();
      arrived = [];
      timers.clearTimeout(documentTimer);
      documentTimer = null;
      store.set(initial());
    },

    /** Keeps the selected extension's details, saved data and logs read until the returned function is called. */
    watch() {
      watchers++;
      if (watchers === 1) follow();
      let watching = true;
      return () => {
        if (watching) watchers--;
        watching = false;
      };
    },
    /** Selects an extension of the project and shows it, on `tab` when given. */
    select(id, tab) {
      update({ selectedId: id, place: "project", ...(tab ? { tab } : {}) });
      follow();
    },
    setTab: (tab) => update({ tab }),
    setPlace: (place) => update({ place }),

    call,
    change,
    /** Any installed extension with its details, read afresh. */
    details,
    /** What any extension keeps in the project, a removed one too, read afresh. */
    savedOf: (id) => bound("reading an extension's saved data", (link) => api.saved(link, { project: get(store).project?.token }, id)),
    /** The names of the API keys saved for a package, or null when they couldn't be read. */
    savedKeysOf: ({ packageId, manifest }) => bound("reading a package's saved keys", (link) => api.savedKeys(link, { project: get(store).project?.token }, { package_id: packageId, manifest })),
    /**
     * Installs `{bytes}`, a package file's, or `{packageId}`, the library's:
     * with the data of the removed copy `reattachFrom`, or over the installed
     * one with `replace`. Marasi starts a version approved before at once when
     * it has no saved data, unless `awaitApproval`. With `project`, a path, it
     * installs only while that project is open.
     */
    async install({ bytes, packageId }, { reattachFrom = null, replace = false, awaitApproval = false, project = null } = {}) {
      if (project && get(store).project?.path !== project) throw superseded("installing an extension");
      const options = { ...(reattachFrom ? { reattach_from: reattachFrom } : {}), ...(replace ? { replace } : {}), ...(awaitApproval ? { await_approval: true } : {}) };
      return change(null, "POST", "/extensions", packageId ? { body: { package_id: packageId, ...options } } : { query: options, raw: bytes, contentType: "application/zip" });
    },
    /**
     * Approves `id` as reviewed: `digest` is the version that was shown, and
     * `settings` the values to save with it. Resolves to `{approved: true,
     * extension}`, or, with another version there now, approves nothing and
     * resolves to `{approved: false, extension}` with that one to review.
     */
    async approve(id, digest, { settings } = {}) {
      try {
        const body = { digest, ...(settings ? { settings } : {}) };
        return { approved: true, extension: await change(id, "POST", `/extensions/${id}/approve`, { body }) };
      } catch (err) {
        if (err?.code !== "extension_changed") throw err;
        return { approved: false, extension: await details(id) };
      }
    },
    /**
     * The extensions that waited when the project was opened, handed over
     * once per opening; empty after that.
     */
    takeWaiting() {
      if (!opened) return [];
      opened = false;
      return installedOf(get(store)).filter(isWaiting);
    },
    setEnabled: (id, enabled) => change(id, "POST", `/extensions/${id}/enable`, { body: { enabled } }),
    /**
     * Saves one of `id`'s settings; its default resets it. Rejects as
     * `revision_conflict` when another client changed them since they were
     * read, once they are read again.
     */
    saveSetting,
    /** Saves an API key of `id`'s package on the instance machine, for every project there. */
    async saveKey(id, key, value) {
      const { packageId } = get(store).all.find((e) => e.id === id) ?? {};
      if (!packageId) throw superseded("saving a key");
      await call(id, "PUT", keyPath(packageId, key), { body: { value } });
      putDetails(id, (now) => ({ savedKeys: [...new Set([...(now.savedKeys ?? []), key])] }));
    },
    /** Uninstalls `id`, keeping its Documents and settings unless `deleteData`. */
    async uninstall(id, { deleteData = false } = {}) {
      const answer = await call(id, "DELETE", `/extensions/${id}`, deleteData ? { query: { delete_data: true } } : {});
      noted(toExtension(answer));
      await read({ same: true }).catch((err) => console.error("Reading the extensions again failed:", err));
    },

    /** extension.added, .updated and .enabled: the extension's summary. */
    onChanged(event) {
      noted(toExtension(event));
      if (event.id === watched()) follow();
    },
    /** extension.removed, which doesn't say whether the saved data went too. */
    async onRemoved(event) {
      noted(toExtension(event));
      await read({ same: true }).catch((err) => console.error("Reading the extensions again failed:", err));
    },
    /** A batch of extension.log events. */
    onLogs(events) {
      const id = watched();
      const mine = events.filter((event) => event.id === id);
      if (!mine.length) return;
      arrived.push(...mine);
      store.update((state) => (state.logs?.id === id ? { ...state, logs: { id, value: joined(state.logs.value, mine.map(toLine)) } } : state));
    },
    /** Reads the watched extension's logs again: some live lines were missed. */
    readLogs,
    /** document.*: an extension's settings and saved data are its Documents. */
    onDocument({ owner_type, owner_id }) {
      if (owner_type !== "extension" || owner_id !== watched() || documentTimer !== null) return;
      documentTimer = timers.setTimeout(() => {
        documentTimer = null;
        const id = watched();
        if (id) Promise.all([readDetails(id), readSaved(id)]);
      }, DOCUMENT_SETTLE_MS);
    },
  };
}
