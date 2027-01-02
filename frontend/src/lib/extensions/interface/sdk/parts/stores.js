// `marasi.store(name, initial, {persist})`: a store as Svelte has them, with
// `subscribe`, `set` and `update`, and two things more:
//
// - `ready`: a promise that resolves once the saved value was read, or
//   couldn't be.
// - `error`: a store of why the value couldn't be read or saved, an Error with
//   a `code`, or null.
//
// Without `persist` it lasts as long as the page does.
import { readonly, writable } from "svelte/store";
import { unwrapForClone } from "../link.js";

const toError = (error) => error && Object.assign(new Error(error.message), { code: error.code });

function cloneInitial(initial) {
  try {
    return structuredClone(initial);
  } catch (err) {
    if (err?.name !== "DataCloneError") throw err;
    return structuredClone(unwrapForClone(initial));
  }
}

function sessionStore(initial) {
  const { subscribe, set, update } = writable(initial);
  return { subscribe, set, update, ready: Promise.resolve(), error: readonly(writable(null)) };
}

function persistedStore(link, win, name, initial) {
  const first = cloneInitial(initial);
  const store = writable(initial);
  const error = writable(null);
  let value = initial;
  let code = null;
  // The changes made before the saved value came, to make again on top of it.
  // Null once it has.
  let early = [];
  // How many changes were made here. The app tells the last one it knew of,
  // and what it tells of an older one doesn't count any more.
  let changes = 0;
  let sending = false;
  let settle;
  const ready = new Promise((resolve) => (settle = resolve));

  const show = (next) => store.set((value = next));
  function report(err) {
    error.set(err);
    if (err && err.code !== code) win.console.error(`The store "${name}" wasn't ${early ? "read" : "saved"}: ${err.message}`);
    code = err?.code ?? null;
  }
  // Changes made in one go are sent as one.
  function send() {
    changes++;
    if (sending) return;
    sending = true;
    queueMicrotask(() => {
      sending = false;
      const mine = changes;
      link.request("store.set", name, value, mine).catch((err) => mine === changes && report(err));
    });
  }
  function change(make) {
    show(make(value));
    if (early) early.push(make);
    else send();
  }

  link.onPush("store", name, ({ seen, found, value: saved, error: failed }) => {
    if (seen !== changes) return;
    if (failed !== undefined) {
      report(toError(failed));
      settle();
    } else show(found ? saved : structuredClone(first));
  });
  link.request("store.open", name).then(
    ({ found, value: saved }) => {
      const again = early;
      early = null;
      report(null);
      if (found) {
        let next = saved;
        for (const make of again) {
          try {
            next = make(next);
          } catch (err) {
            // It didn't expect what is saved.
            win.console.error(err);
          }
        }
        show(next);
      }
      if (again.length) send();
      settle();
    },
    (err) => {
      report(err);
      settle();
    },
  );

  return {
    subscribe: store.subscribe,
    set: (next) => {
      if (early) early = [];
      change(() => next);
    },
    update: change,
    ready,
    error: readonly(error),
  };
}

export function stores(link, win) {
  const made = new Map();
  return {
    /** The store `name`: the same one each time, starting at `initial`. With `persist` it is kept in the project. */
    store(name, initial, { persist = false } = {}) {
      if (typeof name !== "string" || !name) throw new TypeError("A store needs a name");
      const there = made.get(name);
      if (there && there.persist !== persist) throw new TypeError(`The store "${name}" was made ${persist ? "without" : "with"} persist`);
      if (there) return there.store;
      const store = Object.freeze(persist ? persistedStore(link, win, name, initial) : sessionStore(initial));
      made.set(name, { persist, store });
      return store;
    },
  };
}
