// The SDK's persisted stores (`marasi.store`). stores/createInterfaceStores.js
// saves them; the interface hands over each change with a number that only
// grows, and hears that of the last one that counted.
import { integer, json, string } from "../arguments.js";
import { refuse } from "../refusal.js";

const MAX_NAME = 256;

// Marasi trims a name and refuses control characters, so any other would
// never be found again.
function storeName(value) {
  const bytes = new TextEncoder().encode(string(value, "a store's name"));
  if (!value || value !== value.trim() || /\p{Cc}/u.test(value) || new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) !== value) throw refuse("invalid_argument", "a store's name can't be empty, start or end with a space, or hold control characters");
  if (bytes.length > MAX_NAME) throw refuse("invalid_argument", `a store's name can take at most ${MAX_NAME} bytes`);
  return value;
}

// By mount: its open stores, by name.
const open = new WeakMap();

export const stores = {
  operations: {
    "store.open": {
      permission: null,
      run(mount, name) {
        storeName(name);
        const mine = open.get(mount);
        if (!mine) throw refuse("closed", "The interface isn't ready");
        if (mine.has(name)) throw refuse("already_open", `The store "${name}" is open already`);
        const store = mount.app.stores.open(mount, name, (change) => mount.push("store", name, change));
        mine.set(name, store);
        return store.opened;
      },
    },
    "store.set": {
      permission: null,
      whileClosing: true,
      run(mount, name, value, seen) {
        const store = open.get(mount)?.get(name);
        if (!store) throw refuse("not_open", "The store isn't open");
        store.set(json(value, "a store's value"), integer(seen, "seen"));
      },
    },
  },
  start(mount) {
    const mine = new Map();
    open.set(mount, mine);
    return (drained) => {
      for (const store of mine.values()) store.close(drained);
      drained.then(() => open.delete(mount));
    };
  },
};
