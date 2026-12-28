// The Routes tab: which Extension route is picked for each extension, and
// each route's input and last result. Kept apart from the tab, so an input
// survives a look at the Logs. It calls through the extensions store's
// `call`, which it takes as an argument with the clock, for node --test.
import { derived, writable } from "svelte/store";
import { isSuperseded, serviceErrorMessage } from "../lib/service/errors.js";

const NEW_INPUT = "{}";

const routesOf = (ext) =>
  Object.entries(ext.index?.routes ?? {})
    .map(([name, { description = "", readonly = false }]) => ({ name, description, readonly }))
    .sort((a, b) => a.name.localeCompare(b.name));

// The input as the JSON to send: undefined for none, which Marasi reads as
// {}. Throws for text that isn't JSON.
const parsed = (text) => (text.trim() ? JSON.parse(text) : undefined);

function isJSON(text) {
  try {
    parsed(text);
    return true;
  } catch {
    return false;
  }
}

// Why a call got no answer: the extension's own code and message, or Marasi's.
const refused = (err) => ({
  ok: false,
  status: err?.status ?? null,
  code: err?.body?.error ?? err?.code ?? "",
  message: serviceErrorMessage(err, err?.code ? "" : String(err?.message ?? err)),
});

export function createExtensionRoutes(call, now = () => performance.now()) {
  // `picked`: extension id -> route name. `routes`: "<id>/<name>" -> its
  // `{input, result, calling}`.
  const initial = () => ({ picked: {}, routes: {} });
  const store = writable(initial());
  // Bumped by clear: a call still out for the last project shows nothing.
  let generation = 0;

  const put = (id, name, fields) =>
    store.update((state) => {
      const key = `${id}/${name}`;
      return { ...state, routes: { ...state.routes, [key]: { ...state.routes[key], ...fields } } };
    });

  function viewOf(state, ext) {
    const routes = routesOf(ext);
    const route = routes.find((r) => r.name === state.picked[ext.id]) ?? routes[0] ?? null;
    const { input = NEW_INPUT, result = null, calling = false } = state.routes[`${ext.id}/${route?.name}`] ?? {};
    const invalid = !isJSON(input);
    const blocked = ext.status !== "enabled" ? "Not running" : invalid ? "Not valid JSON" : calling ? "Calling" : "";
    return { routes, route, input, invalid, result, calling, blocked };
  }

  let current;
  store.subscribe((state) => (current = state));

  return {
    /**
     * `of(ext)` is the tab for an extension: its `routes` by name, the picked
     * `route` (null without any), its `input` and whether that is `invalid`,
     * its last `result`, whether it is `calling`, and why Call is `blocked`
     * ("" when it isn't). A result is `{ok, status, ms}` with the answer's
     * `text`, or the refusal's `code` and `message`.
     */
    subscribe: derived(store, (state) => ({ of: (ext) => viewOf(state, ext) })).subscribe,
    pick: (id, name) => store.update((state) => ({ ...state, picked: { ...state.picked, [id]: name } })),
    edit: (id, name, input) => put(id, name, { input }),
    /** Calls the picked route of `ext`, unless Call is blocked. */
    async call(ext) {
      const { route, input, blocked } = viewOf(current, ext);
      if (!route || blocked) return;
      const run = generation;
      const show = (result) => run === generation && put(ext.id, route.name, { calling: false, result });
      put(ext.id, route.name, { calling: true, result: null });
      const started = now();
      let ended = null;
      const ms = () => (ended ?? now()) - started;
      const onAnswer = () => (ended = now());
      try {
        const answer = await call(ext.id, "POST", `/extensions/${ext.id}/fn/${encodeURIComponent(route.name)}`, { body: parsed(input), onAnswer });
        show({ ok: true, status: 200, ms: ms(), text: JSON.stringify(answer, null, 2) });
      } catch (err) {
        const { ok, status, code, message } = refused(err);
        show(isSuperseded(err) ? null : { ok, status, ms: ms(), code, message });
      }
    },
    /** Forgets the project. */
    clear() {
      generation++;
      store.set(initial());
    },
  };
}
