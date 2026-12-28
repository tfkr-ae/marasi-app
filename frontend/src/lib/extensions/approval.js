// The approval prompt (ApprovalModal.svelte, registered as ApproveExtension)
// and the only ways to it: an install or update started in this client, and
// Review. No event opens it, so what another client installs only shows as
// waiting. `app` is `{store, modalStore, toastStore}`, with `library`
// (extensionLibrary) for what comes from there.
//
// Marasi gives a removed copy's data back only as it installs, and starts a
// fresh copy at once when its version is approved here. So a package whose
// data the project keeps isn't installed until the researcher has chosen
// (addToProject): its prompt shows the library's package, `meta.kept` holds
// the copies to choose from, and approveShown or postpone installs it.
import { get } from "svelte/store";
import { currentSettings } from "./keptData.js";
import { toastDone, toastError } from "../toasts.js";
import { toastRefusal } from "./extensionText.js";

const openPrompt = ({ modalStore }, ext, choice) => modalStore.trigger({ type: "component", component: "ApproveExtension", meta: { ext, ...choice } });

/** Says what became of an extension that doesn't wait. `done` is what was done to it, such as "installed". */
export function toastOutcome(toastStore, { name, status }, done) {
  if (status === "error") return toastError(toastStore, `${name} didn't load`);
  return toastDone(toastStore, status === "enabled" ? `${name} is running` : `${name} ${done}`);
}

/**
 * Runs `send`, an install or update that resolves to the extension with its
 * details (extensionsStore.install or .change), selects the extension and,
 * when it waits for approval, opens the prompt. Resolves to whether it went through.
 */
export async function startInstall(app, send) {
  try {
    const ext = await send();
    app.store.select(ext.id);
    if (ext.status === "untrusted") openPrompt(app, ext);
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
    if (ext.status === "untrusted") openPrompt(app, ext);
  } catch (err) {
    toastRefusal(app.toastStore, "Not opened", err);
  }
}

/**
 * Adds the library's `pkg` to the project. With data kept from a removed copy
 * the prompt opens first, over nothing installed: `ext` is then the package,
 * with a null id and the settings a fresh copy has.
 */
export async function addToProject(app, pkg) {
  const { store, library } = app;
  let kept;
  let savedKeys;
  try {
    kept = await library.keptOf(pkg);
    if (kept.length) savedKeys = await library.savedKeys(pkg);
  } catch (err) {
    return toastRefusal(app.toastStore, "Not added", err);
  }
  if (!kept.length) return startInstall(app, () => library.install(pkg.packageId));
  const ext = { ...pkg, id: null, status: "untrusted", enabled: true, replacedPermissions: null, settings: currentSettings(pkg.manifest?.settings, {}), savedKeys };
  openPrompt(app, ext, { kept, project: get(store).project?.path });
}

/** Replaces the project's copy with the library's package. */
export const replaceFromLibrary = (app, packageId) => startInstall(app, () => app.library.install(packageId, { replace: true }));

/**
 * Approves the version the prompt shows, `meta.ext`, saving `settings` with
 * it. One not installed yet (`meta.kept`) is installed first, with the data
 * of the copy `restore`, or fresh with null; `onInstalled` gets it, whatever
 * becomes of the approval. Resolves as extensionsStore.approve does.
 */
export async function approveShown({ store, library }, { ext, kept = [], project }, restore, { settings, onInstalled = () => {} } = {}) {
  if (!kept.length) return store.approve(ext.id, ext.digest, { settings });
  const installed = await library.install(ext.packageId, { reattachFrom: restore, project });
  store.select(installed.id);
  onInstalled(installed);
  // Approved here before, a fresh copy already runs.
  if (installed.status !== "untrusted" && !settings) return { approved: true, extension: installed };
  return store.approve(installed.id, ext.digest, { settings });
}

/**
 * Not now, for a prompt whose extension isn't installed yet: installs it with
 * the data of `restore`, or of the newest copy when a fresh start was picked,
 * since Marasi would start a fresh copy of an approved version.
 */
export async function postpone({ store, library, toastStore }, { ext, kept, project }, restore) {
  try {
    const installed = await library.install(ext.packageId, { reattachFrom: restore ?? kept[0].id, project });
    store.select(installed.id);
  } catch (err) {
    toastRefusal(toastStore, "Not added", err);
  }
}
