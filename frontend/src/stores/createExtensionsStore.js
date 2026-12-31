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
import { isSuperseded, placeLeft, ServiceError, superseded } from "../lib/service/errors.js";
import { declaredSettings, nonDefault } from "../lib/extensions/settings.js";
import { toDetails, toExtension, toLine } from "./extensionsApi.js";
import { createEchoTracker } from "./ownWriteEcho.js";

/** As many log lines as Marasi keeps of an extension. */
const MAX_LINES = 500;
/** A burst of Document changes reads once this long after its first. */
const DOCUMENT_SETTLE_MS = 300;
/** How long after a call got no answer the app may still notice that the connection dropped. */
const DROP_NOTICE_MS = 2000;
/** How often a read starts over when the project keeps changing under it. */
const READ_TRIES = 3;

// Refusals that mean the rigs aren't what the app shows any more.
const STALE = new Set(["project_changed", "rig_changed", "rig_removed", "rig_untrusted", "rig_already_installed", "rig_not_removed", "not_found"]);

// Whether a refused call read the rigs again: what it was for has changed.
const isStale = (err) => STALE.has(err?.code);

// Refusals that mean another client saved the settings since they were read.
const CONFLICTS = new Set(["revision_conflict", "rig_settings_exist"]);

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

  // The details read of `extension`, null for another version's: its actions
  // and settings don't go with the token of the one that is there now.
  const detailsOf = ({ details }, extension) => (extension && details?.id === extension.id && details.value.digest === extension.digest ? details.value : null);

  // Bumped by clear: what was out for the last project changes nothing.
  let generation = 0;
  // Counts the changes seen, with the newest one of each extension.
  let seen = 0;
  let changes = new Map();
  // Whether a project was opened since takeWaiting was last asked.
  let opened = false;
  let watchers = 0;
  let documentTimer = null;
  const ownSecretWrites = createEchoTracker();
  const reads = { list: latestRequest(), details: latestRequest(), saved: latestRequest(), logs: latestRequest(), savedKeys: latestRequest() };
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
  async function readList({ same = false } = {}) {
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
        const unchanged = list.filter((e) => !newer.some((n) => n.id === e.id));
        update({ loaded: true, project, all: [...unchanged, ...newer].sort(byName) });
        break;
      } catch (err) {
        if (!live() || isSuperseded(err)) return;
        if (err?.code !== "project_changed" || tries >= READ_TRIES) throw err;
      }
    }
    await follow();
  }

  // Reads the list. A newer read replaces one that is out, which then waits
  // for it: whoever asked finds the list there, unless the project was left.
  let newest = null;
  async function read(options) {
    const run = generation;
    let mine = (newest = readList(options));
    await mine;
    while (mine !== newest && run === generation) await (mine = newest);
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

  const tokensOf = (id) => {
    const { project, all } = get(store);
    return { project: project?.token, extension: all.find((e) => e.id === id)?.token };
  };

  /**
   * The project and connection open now, as `at` for a call made later:
   * `live()` is false once the app has left either.
   */
  function bind() {
    const run = generation;
    const link = api.bind();
    return { link, live: () => run === generation && link.live() };
  }

  /**
   * The project and instance open now, which a reconnect to both doesn't
   * leave, unlike bind():
   *
   * - `left()` is "" while the app is there, or on its way back, else the
   *   code that says what changed: "project_changed" or "connection_changed".
   * - `bind()` is the store's, and throws once the app has left. A call made
   *   with it while the project is read again is only sent if that is still
   *   the same one.
   * - `run(work)` calls `work(at, again)`, with `at` for its calls, once the
   *   app is connected. It calls it again, with `again` true, when a reconnect
   *   cut it off, so what it sends must bear being sent twice. It rejects
   *   once the app has left.
   */
  function place() {
    const run = generation;
    const { where } = get(api.instance);
    let path = get(store).project?.path ?? null;
    function left() {
      if (get(api.instance).where !== where) return "connection_changed";
      const { project } = get(store);
      if (path === null && run === generation) path = project?.path ?? null;
      if (path === null) return run === generation ? "" : "project_changed";
      // With none, the project is being read again, such as after a restart.
      return project && project.path !== path ? "project_changed" : "";
    }
    const stay = () => {
      const code = left();
      if (code) throw placeLeft("a step in a project", code);
    };
    // Resolves once `is` holds of the instance, or to false after `ms`.
    const until = (is, ms) =>
      new Promise((resolve) => {
        let stop = null;
        let timer = null;
        let ended = false;
        const end = (answer) => {
          if (ended) return;
          ended = true;
          stop?.();
          timers.clearTimeout(timer);
          resolve(answer);
        };
        stop = api.instance.subscribe((now) => is(now) && end(true));
        if (ended) stop();
        else if (ms) timer = timers.setTimeout(() => end(false), ms);
      });
    const back = () => until((now) => now.where !== where || !now.returning);
    const dropped = () => until((now) => now.where !== where || now.returning, DROP_NOTICE_MS);
    // A restarted service has other tokens for the same project; the refusal
    // read them. The tries end when it has another project open.
    const cutOff = async (err, tries) => isSuperseded(err) || (err?.code === "unreachable" ? dropped() : err?.code === "project_changed" && tries < READ_TRIES);
    return {
      left,
      bind() {
        stay();
        const at = bind();
        return { ...at, live: () => at.live() && !left() };
      },
      async run(work) {
        let again = false;
        for (let tries = 1; ; tries++) {
          await back();
          stay();
          try {
            if (!get(store).project) await read();
            stay();
            return await work(bind(), again);
          } catch (err) {
            stay();
            if (!(await cutOff(err, tries))) throw err;
            again = true;
          }
        }
      },
    };
  }

  // Runs `send(link)` bound to the project and connection of `at`, and
  // rejects as superseded once the app has left either.
  async function bound(what, send, at = bind()) {
    const checked = () => {
      if (!at.live()) throw superseded(what);
    };
    try {
      checked();
      if (!get(store).project) await read();
      checked();
      const answer = await send(at.link);
      checked();
      return answer;
    } catch (err) {
      checked();
      if (isStale(err)) await read({ same: true }).catch((e) => console.error("Reading the extensions again failed:", e));
      throw err;
    }
  }

  // Runs `send(link, tokens)` with the Project token, and `id`'s Extension
  // token while it has one. `id` is null for a call about no installed
  // extension, and `what` names the call. `onAnswer` runs once it is answered
  // or refused, before a refusal reads the extensions again.
  const call = (id, what, send, { onAnswer = () => {}, at } = {}) => bound(what, (link) => send(link, tokensOf(id)).finally(onAnswer), at);

  // A read about any extension or package, with the Project token alone.
  const readWith = (what, send) => bound(what, (link) => send(link, { project: get(store).project?.token }));

  // A call answered with the installation (extensionsApi's change), which then shows.
  async function change(id, what, send, { beforePut, ...options } = {}) {
    const since = seen;
    const { extension, details } = await call(id, what, send, options);
    const shown = { ...extension, ...details };
    if (beforePut) await beforePut(shown);
    if (!(changes.get(extension.id)?.at > since)) {
      put(extension);
      if (extension.id === watched()) follow();
    }
    return { ...shown, savedKeys: await savedKeysOf(shown) };
  }

  const savedKeysOf = (pkg) => readWith("reading a package's saved keys", (link, tokens) => api.savedKeys(link, tokens, pkg));

  // Saves one setting over the ones shown. Those at their default are left
  // out, which is how Marasi resets one.
  async function writeSetting(id, key, value) {
    const shown = () => detailsOf(get(store), get(store).all.find((e) => e.id === id));
    if (!shown()) await readDetails(id);
    const details = shown();
    if (!details) throw new Error("The rig's settings couldn't be read");
    const settings = { ...details.settings, [key]: value };
    try {
      const settingsDocument = await call(id, "saving a setting", (link, tokens) =>
        api.saveSettings(link, tokens, id, details.settingsDocument, nonDefault(declaredSettings(details), settings)),
      );
      putDetails(id, (now) => ({ settings: { ...now.settings, [key]: value }, settingsDocument }));
    } catch (err) {
      // With the extension still there, not_found is about the Document.
      const gone = err?.code === "not_found" && installedOf(get(store)).some((e) => e.id === id);
      if (!gone && !CONFLICTS.has(err?.code)) throw err;
      await readDetails(id);
      throw new ServiceError(`saving a setting: revision_conflict: another client changed the settings`, { status: err.status, code: "revision_conflict", ids: [] });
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

  const details = (id) => readWith("reading an extension", (link, tokens) => api.details(link, tokens, id));

  const isWaiting = (extension) => extension.status === "untrusted";

  const view = derived(store, (state) => {
    const selected = selectedOf(state);
    const part = (key) => (state[key]?.id === selected.id ? state[key].value : null);
    const installed = installedOf(state);
    return {
      loaded: state.loaded,
      /** The project they were read from, `{path, token}`, or null. */
      project: state.project,
      /** The project's extensions, by name. */
      installed,
      /** Those that wait for approval. */
      waiting: installed.filter(isWaiting),
      /** The removed extensions the project still lists, with saved data or without. */
      removed: state.all.filter((e) => !isInstalled(e)),
      /**
       * The selected extension, or null with none installed: with toDetails'
       * fields and `savedKeys` once they are read, and `saved`, its
       * `{documents, bytes, settings}`, and `logs`, its lines, null until read.
       */
      selected: selected && { ...detailsOf(state, selected), ...selected, saved: part("saved"), logs: part("logs") },
      tab: state.tab,
      place: state.place,
    };
  });

  return {
    subscribe: view.subscribe,
    async load() {
      const run = generation;
      await read();
      if (run === generation) opened = true;
    },
    /** Hydrates the project token and rig list from GET /project/bootstrap (zero HTTP unless watched). */
    async hydrate({ service, rigs } = {}, { resync = false } = {}) {
      if (!service || !rigs) return resync ? read() : this.load();
      const run = generation;
      reads.list.start();
      const project = { path: service.project ?? "", token: service.project_token ?? "" };
      const list = (rigs.items ?? []).map(toExtension);
      update({ loaded: true, project, all: [...list].sort(byName) });
      if (!resync && run === generation) opened = true;
      await follow();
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
      ownSecretWrites.clear();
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

    bind,
    place,
    call,
    /** Any installed extension with its details, read afresh. */
    details,
    /** What any extension keeps in the project, a removed one too, read afresh. */
    savedOf: (id) => readWith("reading an extension's saved data", (link, tokens) => api.saved(link, tokens, id)),
    /** The names of the API keys saved for a package, or null when they couldn't be read. */
    savedKeysOf,
    /**
     * Installs `{bytes}`, a package file's, or `{packageId}`, the library's:
     * with the data of the removed copy `reattachFrom`, or over the installed
     * one with `replace`. Marasi starts a version approved before at once when
     * it has no saved data, unless `awaitApproval`. `at` (bind) is where it goes.
     */
    install: (from, { at, ...options } = {}) => change(null, "installing an extension", (link, tokens) => api.install(link, tokens, from, options), { at }),
    /**
     * Approves `id` as reviewed: `digest` is the version that was shown,
     * `settings` the values to save with it, and `settingsToken` the saved
     * settings precondition from `details(id)`. Resolves to `{approved: true,
     * extension}`, or, when the version or saved settings changed since they
     * were reviewed, approves nothing and resolves to `{approved: false,
     * extension}` with the current one to review.
     */
    async approve(id, digest, { settings, settingsToken } = {}) {
      try {
        return {
          approved: true,
          extension: await change(id, "approving an extension", (link, tokens) => api.approve(link, tokens, id, digest, { settings, settingsToken })),
        };
      } catch (err) {
        if (err?.code !== "rig_changed" && err?.code !== "rig_settings_changed") throw err;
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
    setEnabled: (id, enabled) => change(id, "switching an extension", (link, tokens) => api.enable(link, tokens, id, enabled)),
    /** Calls `id`'s Extension route `name` with `input`. Takes call's options. */
    callRoute: (id, name, input, options) => call(id, "calling an Extension route", (link, tokens) => api.callRoute(link, tokens, id, name, input), options),
    /** Reads one of `id`'s own files as text: `path` is as in the manifest, "assets/…". */
    asset: (id, path) => call(id, "reading an extension's file", (link, tokens) => api.asset(link, tokens, id, path)),
    /** Reads all source files of `id` across all statuses (`GET /rigs/{id}/files`). */
    files: (id) => readWith("reading a rig's source files", (link, tokens) => api.files(link, tokens, id)),
    /** Downloads the `.marasi-rig` archive bytes of `id` (`GET /rigs/{id}/archive`). */
    archive: (id) => readWith("exporting a rig archive", (link, tokens) => api.archive(link, tokens, id)),
    /**
     * Installs or saves an in-memory JSON `files` map (`POST /rigs`).
     * Passing `rigToken` sends `X-Marasi-Rig-Token` so concurrent edits by
     * another client fail with `409 rig_changed` instead of silently clobbering.
     */
    saveFiles: (files, { rigToken = "", at, beforePut, ...options } = {}) =>
      change(
        null,
        "saving a rig",
        (link, tokens) => api.install(link, { ...tokens, extension: rigToken }, { files }, options),
        { at, beforePut },
      ),
    /**
     * Saves one of `id`'s settings; its default resets it. Rejects as
     * `revision_conflict` when another client changed them since they were
     * read, once they are read again.
     */
    saveSetting,
    /** Saves an API key of `id`'s package on the instance machine, for every project there. */
    async saveKey(id, key, value) {
      const ext = get(store).all.find((e) => e.id === id);
      const { packageId } = ext ?? {};
      if (!packageId) throw superseded("saving a key");
      const echo = ownSecretWrites.begin(`${packageId}\0${key}`);
      try {
        await call(id, "saving an API key", (link, tokens) => api.saveKey(link, tokens, packageId, key, value));
        echo.done();
      } catch (err) {
        echo.cancel();
        throw err;
      }
      if (detailsOf(get(store), ext)) {
        putDetails(id, (now) => ({ savedKeys: [...new Set([...(now.savedKeys ?? []), key])] }));
      } else if (id === watched()) {
        readDetails(id);
      }
    },
    /** Rereads only the installed rig(s) matching `packageId` (e.g. after a library change). */
    async refreshPackage(packageId) {
      if (!packageId) return;
      const run = generation;
      const matches = installedOf(get(store)).filter((e) => e.packageId === packageId);
      if (!matches.length) return;
      await Promise.all(
        matches.map(async ({ id }) => {
          const since = seen;
          try {
            const { extension } = await readWith("reading a rig", (link, tokens) => api.get(link, tokens, id));
            if (run !== generation || changes.get(extension.id)?.at > since) return;
            put(extension);
          } catch (err) {
            if (run === generation && !isSuperseded(err) && !isStale(err)) console.error("Reading a rig failed:", err);
          }
        }),
      );
    },
    /** rig.secret.updated / rig.secret.removed: rereads only the watched rig's saved keys. */
    async onSecretChanged({ package_id, key } = {}) {
      if (!package_id) return;
      if (key && ownSecretWrites.take(`${package_id}\0${key}`)) return;
      const id = watched();
      if (!id) return;
      const selected = selectedOf(get(store));
      if (!selected || selected.id !== id || selected.packageId !== package_id) return;
      const shown = detailsOf(get(store), selected);
      if (!shown) {
        await readDetails(id);
        return;
      }
      const run = generation;
      const latest = reads.savedKeys.start();
      const digest = selected.digest;
      try {
        const savedKeys = await api.savedKeys(api.bind(), { project: get(store).project?.token }, { packageId: package_id, manifest: shown.manifest });
        if (run !== generation || !latest()) return;
        const current = get(store).details;
        if (current?.id !== id || current.value.digest !== digest) return;
        update({ details: { id, value: { ...current.value, savedKeys } } });
      } catch (err) {
        if (run === generation && latest() && !isSuperseded(err) && !isStale(err)) console.error("Reading a rig's saved keys failed:", err);
      }
    },
    /** Uninstalls `id`, keeping its Documents and settings unless `deleteData`. */
    async uninstall(id, { deleteData = false } = {}) {
      noted(await call(id, "uninstalling an extension", (link, tokens) => api.uninstall(link, tokens, id, { deleteData })));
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
    /** document.*: a rig's settings and saved data are its Documents. */
    onDocument({ owner_type, owner_id }) {
      if (owner_type !== "rig" || owner_id !== watched() || documentTimer !== null) return;
      documentTimer = timers.setTimeout(() => {
        documentTimer = null;
        const id = watched();
        if (id) Promise.all([readDetails(id), readSaved(id)]);
      }, DOCUMENT_SETTLE_MS);
    },
  };
}
