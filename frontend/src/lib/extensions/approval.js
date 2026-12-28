// The approval prompt (ApprovalModal.svelte, registered as ApproveExtension)
// and the only ways to it: an install or update started in this client, and
// Review. No event opens it, so what another client installs only shows as
// waiting. `app` is `{store, modalStore, toastStore, interfaces}`, the last one
// interfaceApprovals, with `library` (extensionLibrary) for what comes from
// there.
//
// Marasi gives a removed copy's saved data back only as it installs. So a
// package with such copies isn't installed until the researcher has chosen
// (promptOverCopies): `meta.copies` are the ones to choose from, `meta.from`
// what to install and `meta.place` where, and the prompt (approvalPrompt.js)
// installs it.
import { get } from "svelte/store";
import { modalClosed } from "../overlayIsolation.js";
import { toastDone, toastError } from "../toasts.js";
import { toastRefusal } from "./extensionText.js";
import { currentSettings } from "./savedData.js";

// Skeleton takes away a modal that opens while another one fades out.
async function openPrompt({ modalStore }, ext, choice = {}) {
  await modalClosed();
  if (choice.place?.left()) return false;
  modalStore.trigger({ type: "component", component: "ApproveExtension", meta: { ext, ...choice } });
  return true;
}

/** Says what became of an extension that doesn't wait. `done` is what was done to it, such as "installed". */
export function toastOutcome(toastStore, { name, status }, done) {
  if (status === "error") return toastError(toastStore, `${name} didn't load`);
  return toastDone(toastStore, status === "enabled" ? `${name} is running` : `${name} ${done}`);
}

/**
 * Runs `send`, an install or update that resolves to the extension with its
 * details (extensionsStore.install), selects the extension and,
 * when it waits for approval, opens the prompt. Resolves to whether it went through.
 */
export async function startInstall(app, send) {
  try {
    const ext = await send();
    app.store.select(ext.id);
    if (ext.status === "untrusted") await openPrompt(app, ext);
    else toastOutcome(app.toastStore, ext, "installed");
    return true;
  } catch (err) {
    toastRefusal(app.toastStore, "Not installed", err);
    return false;
  }
}

/** Opens the prompt for an extension that waits, read afresh. */
export async function reviewExtension(app, id) {
  try {
    const ext = await app.store.details(id);
    if (ext.status === "untrusted") await openPrompt(app, ext);
  } catch (err) {
    toastRefusal(app.toastStore, "Not opened", err);
  }
}

/**
 * Opens the prompt over nothing installed when removed copies of `pkg` (one
 * of extensionLibrary's `packages`) left saved data in the project: `ext` is
 * then the package, with a null id and the settings a fresh copy has. `from`
 * is what extensionsStore.install takes. Resolves to whether it opened.
 */
async function promptOverCopies(app, pkg, from, place) {
  const { store, library } = app;
  const copies = await library.copiesOf(pkg);
  if (!copies.length) return false;
  const savedKeys = await store.savedKeysOf(pkg);
  const ext = { ...pkg, id: null, status: "untrusted", enabled: true, replacedPermissions: null, settings: currentSettings(pkg.manifest?.settings, {}), savedKeys };
  return openPrompt(app, ext, { copies, from, place });
}

/** Adds the library's `pkg` to the project, sent again over what a lost connection may have installed. Resolves to whether it went through, or its prompt opened. */
export async function addToProject(app, pkg) {
  const place = app.store.place();
  const from = { packageId: pkg.packageId };
  try {
    if (await place.run(() => promptOverCopies(app, pkg, from, place))) return true;
  } catch (err) {
    toastRefusal(app.toastStore, "Not added", err);
    return false;
  }
  return startInstall(app, () => place.run((at, again) => app.store.install(from, { replace: again, at })));
}

/**
 * Installs a package file, over an installed copy of the same package, in the
 * project it was picked in: `place` (extensionsStore.place), taken as the
 * picker opens. A reconnect there doesn't leave it, and an install cut off by
 * one is sent again, which Marasi takes as the same. `read` resolves to the
 * file's bytes. Resolves as addToProject does.
 */
export async function installFile(app, read, place = app.store.place()) {
  const { store, library } = app;
  let from;
  // Which package it is matters only with a removed copy to restore.
  async function prompted() {
    const { loaded, removed } = get(store);
    const pkg = removed.length || !loaded ? await library.packageOf(from.bytes) : null;
    const replaces = get(store).installed.some((e) => e.packageId === pkg?.packageId);
    return Boolean(pkg && !replaces && (await promptOverCopies(app, pkg, from, place)));
  }
  try {
    from = { bytes: await read() };
    if (await place.run(prompted)) return true;
  } catch (err) {
    toastRefusal(app.toastStore, "Not installed", err);
    return false;
  }
  return startInstall(app, () => place.run((at) => store.install(from, { replace: true, at })));
}

/** Replaces the project's copy with the library's package, which always asks. */
export const replaceFromLibrary = (app, packageId) => startInstall(app, () => app.store.install({ packageId }, { replace: true, awaitApproval: true }));
