// Whether an extension's interface may run on this device, which keeps its
// own approvals, by the HTML it received with the permissions it was shown
// (docs/adr/2026-12-28-interface-approval-is-kept-per-device-by-html-hash.md).
// A version from `extension push --watch` may also run on the extension's last
// approval, without becoming an approved one. Its value changes with each
// approval and each such mark, for the pages that ask or run one.
//
// An approval also keeps whether it said "Starts with the project". That never
// decides whether an interface asks, only whether it may start unvisited.
import { get, writable } from "svelte/store";
import { openableInterface } from "../lib/extensions/interface/manifest.js";
import { isSuperseded } from "../lib/service/errors.js";

/**
 * `extensions` is the extensions store. `device` keeps the approvals
 * (interface_approval.go): `review(packageId, html, permissions)` resolves to
 * `{approved, background, known, permissions, last_background}`: whether the
 * HTML was approved and such an approval said that it starts with the project,
 * then whether any was approved for the package, and what the last one had.
 * `approve(packageId, html, permissions, background)` adds one.
 * `allowed` is a store of whether interfaces may run (interfacesAllowed).
 */
export function createInterfaceApprovals(extensions, device, allowed) {
  const store = writable(0);
  // By extension id: the version approved in the app whose HTML is still to
  // be read, and `reading` while it is.
  const covered = new Map();

  async function approve({ packageId, permissions, background }, html) {
    await device.approve(packageId, html, permissions, background);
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
      const found = openableInterface(manifest);
      if (!found || !get(allowed)) return;
      const { ui, background } = found;
      covered.set(id, { id, digest, packageId, permissions, ui, background, reading: null });
      follow();
    },
    /**
     * Whether `html`, received for `entry` (extensionInterfaces), may run
     * here: `{approved, watched, agreed, permissions}`. `approved` is for good.
     * `watched` is only while Marasi marks the version as a watched one.
     * `agreed` is whether the approval it runs by said that it starts with
     * the project.
     * `permissions` are those approved last for its extension, or null.
     */
    async review(entry, html) {
      const { id, digest, packageId, permissions } = entry;
      const at = get(store);
      await covered.get(id)?.reading;
      const { approved, background, known, permissions: before, last_background } = await device.review(packageId, html, permissions);
      // One approved meanwhile, with its extension: this answer may be from before.
      if (!approved && get(store) !== at) return this.review(entry, html);
      const last = known ? before : null;
      // The mark is read last, since it may have gone meanwhile.
      const watched = !approved && isWatched({ id, digest }, last);
      return { approved, watched, agreed: approved ? background : watched && last_background, permissions: last };
    },
    /**
     * Whether the approval of `extension`'s interface, given with its
     * details, said that it starts with the project. Marasi serves no HTML of
     * one that is off; then the package's last approval says.
     */
    async agreed(extension) {
      const { id, packageId, permissions, status, manifest } = extension;
      const found = openableInterface(manifest);
      if (!found?.background) return false;
      if (status !== "enabled") return (await device.review(packageId, "", permissions)).last_background;
      return (await this.review(extension, await extensions.asset(id, found.ui))).agreed;
    },
    /** Approves `html` for `entry` with its permissions. */
    approve,
  };
}
