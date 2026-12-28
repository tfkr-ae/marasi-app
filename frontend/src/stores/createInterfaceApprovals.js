// Whether an extension's interface may run on this device, which keeps its
// own approvals, by the HTML it received with the permissions it was shown
// (docs/adr/2026-12-28-interface-approval-is-kept-per-device-by-html-hash.md).
// A version from `extension push --watch` may also run on the extension's last
// approval, without becoming an approved one. Its value changes with each
// approval and each such mark, for the pages that ask or run one.
import { get, writable } from "svelte/store";
import { interfaceOf } from "../lib/extensions/interface/manifest.js";
import { isSuperseded } from "../lib/service/errors.js";

/**
 * `extensions` is the extensions store. `device` keeps the approvals
 * (interface_approval.go): `review(packageId, html, permissions)` resolves to
 * `{approved, known, permissions}`, the last two whether any was approved for
 * the package and with which permissions last, and
 * `approve(packageId, html, permissions)` adds one.
 * `allowed` is a store of whether interfaces may run (interfacesAllowed).
 */
export function createInterfaceApprovals(extensions, device, allowed) {
  const store = writable(0);
  // By extension id: the version approved in the app whose HTML is still to
  // be read, and `reading` while it is.
  const covered = new Map();

  async function approve({ packageId, permissions }, html) {
    await device.approve(packageId, html, permissions);
    store.update((n) => n + 1);
  }

  const versionOf = (id) => get(extensions).installed.find((e) => e.id === id);

  async function readCovered({ id, digest, ui, ...reviewed }) {
    try {
      const html = await extensions.asset(id, ui);
      if (versionOf(id)?.digest === digest) await approve(reviewed, html);
    } catch (err) {
      if (!isSuperseded(err)) console.error("Approving an extension's interface failed:", err);
    }
  }

  // Marasi serves a file only while its extension is on.
  function follow() {
    for (const [id, cover] of covered) {
      if (cover.reading) continue;
      const now = versionOf(id);
      if (now?.digest !== cover.digest) covered.delete(id);
      else if (now.status === "enabled") cover.reading = readCovered(cover).finally(() => covered.get(id) === cover && covered.delete(id));
    }
  }
  extensions.subscribe(follow);

  let marked = "";
  extensions.subscribe(({ installed }) => {
    const now = installed.filter((e) => e.development).map((e) => e.id).join(" ");
    if (now === marked) return;
    marked = now;
    store.update((n) => n + 1);
  });

  // Whether the version with `digest` runs as a watched one: Marasi's mark
  // for it, as it is now, and no permission that `last`, its extension's last
  // approval, didn't have.
  function isWatched({ id, digest }, last) {
    const now = versionOf(id);
    return now?.digest === digest && now.status === "enabled" && now.development && last !== null && now.permissions.every((p) => last.includes(p));
  }

  return {
    subscribe: store.subscribe,
    /**
     * Approves the interface of `extension`, which was just approved in the
     * app: with its details, as it was reviewed. One that is off is approved
     * once it is turned on, while the project stays open. If that fails, the
     * interface asks when it is opened. While interfaces are off, the
     * approval was for the Lua only.
     */
    cover({ id, digest, packageId, permissions, manifest }) {
      const { ui } = interfaceOf(manifest) ?? {};
      if (!ui || !get(allowed)) return;
      covered.set(id, { id, digest, packageId, permissions, ui, reading: null });
      follow();
    },
    /**
     * Whether `html`, received for `entry` (extensionInterfaces), may run
     * here: `{approved, watched, permissions}`. `approved` is for good.
     * `watched` is only while Marasi marks the version as a watched one.
     * `permissions` are those approved last for its extension, or null.
     */
    async review(entry, html) {
      const { id, digest, packageId, permissions } = entry;
      const at = get(store);
      await covered.get(id)?.reading;
      const { approved, known, permissions: before } = await device.review(packageId, html, permissions);
      // One approved meanwhile, with its extension: this answer may be from before.
      if (!approved && get(store) !== at) return this.review(entry, html);
      const last = known ? before : null;
      // The mark is read last, since it may have gone meanwhile.
      return { approved, watched: !approved && isWatched({ id, digest }, last), permissions: last };
    },
    /** Approves `html` for `entry` with its permissions. */
    approve,
  };
}
