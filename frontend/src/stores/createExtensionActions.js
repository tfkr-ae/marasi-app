// The actions the project's running extensions offer, for the menus. The
// extensions list has no manifests, so this follows the extensions store and
// reads each running extension's once per package digest: a menu opens with
// what is here and reads nothing. Its value is
// [{ id, name, digest, actions: [{ id, label, on, route, confirm }] }], by
// name, without the extensions that offer none.
import { writable } from "svelte/store";
import { isSuperseded } from "../lib/service/errors.js";

/** `extensions` is the extensions store: what is installed, and `details(id)`. */
export function createExtensionActions(extensions) {
  const store = writable([]);
  // By extension id: the digest and actions last read.
  const known = new Map();
  // By extension id: the listing a read was tried for. A list read again
  // brings a new one, so a read that failed is tried again then.
  const tried = new Map();
  let installed = [];

  function publish() {
    store.set(
      installed.flatMap(({ id, name, digest, status }) => {
        const read = known.get(id);
        return status === "enabled" && read?.digest === digest && read.actions.length ? [{ id, name, digest, actions: read.actions }] : [];
      }),
    );
  }

  async function readActions(extension) {
    tried.set(extension.id, extension);
    try {
      const { digest, manifest } = await extensions.details(extension.id);
      // One of another version is dropped: that version's listing reads its own.
      if (installed.find((e) => e.id === extension.id)?.digest !== digest) return;
      known.set(extension.id, { digest, actions: manifest?.actions ?? [] });
      publish();
    } catch (err) {
      if (!isSuperseded(err)) console.error("Reading an extension's actions failed:", err);
    }
  }

  extensions.subscribe((view) => {
    if (view.installed.length === installed.length && view.installed.every((e, i) => e === installed[i])) return;
    installed = view.installed;
    for (const map of [known, tried]) for (const id of map.keys()) if (!installed.some((e) => e.id === id)) map.delete(id);
    publish();
    for (const e of installed) {
      if (e.status === "enabled" && known.get(e.id)?.digest !== e.digest && tried.get(e.id) !== e) readActions(e);
    }
  });

  return { subscribe: store.subscribe };
}
