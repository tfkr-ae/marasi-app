// The approval prompt (ApprovalModal.svelte, registered as ApproveExtension)
// and the only ways to it: an install or update started in this client, and
// Review. No event opens it, so what another client installs only shows as
// waiting. `app` is `{store, modalStore, toastStore}`, with `library`
// (extensionLibrary) for what comes from there.
//
// Marasi gives a removed copy's data back only as it installs. So a package
// whose data the project keeps isn't installed until the researcher has
// chosen (promptOverKept): `meta.kept` holds the copies to choose from,
// `meta.from` what to install, and approveShown or postpone installs it, held
// for approval so that nothing starts before it was reviewed.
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
 * details (extensionsStore.install), selects the extension and,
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
 * Opens the prompt over nothing installed when the project keeps data of
 * removed copies of `pkg` (one of extensionLibrary's `packages`): `ext` is then
 * the package, with a null id and the settings a fresh copy has. `from` is what
 * extensionsStore.install takes. Resolves to whether it opened.
 */
async function promptOverKept(app, pkg, from) {
  const { store, library } = app;
  const kept = await library.keptOf(pkg);
  if (!kept.length) return false;
  const savedKeys = await library.savedKeys(pkg);
  const ext = { ...pkg, id: null, status: "untrusted", enabled: true, replacedPermissions: null, settings: currentSettings(pkg.manifest?.settings, {}), savedKeys };
  openPrompt(app, ext, { kept, from, project: get(store).project?.path });
  return true;
}

/** Adds the library's `pkg` to the project. Resolves to whether it went through, or its prompt opened. */
export async function addToProject(app, pkg) {
  const from = { packageId: pkg.packageId };
  try {
    if (await promptOverKept(app, pkg, from)) return true;
  } catch (err) {
    toastRefusal(app.toastStore, "Not added", err);
    return false;
  }
  return startInstall(app, () => app.store.install(from));
}

/**
 * Installs a package file, over an installed copy of the same package. `read`
 * resolves to its bytes. Resolves as addToProject does.
 */
export async function installFile(app, read) {
  const { store, library } = app;
  let from;
  try {
    from = { bytes: await read() };
    // Which package it is matters only with a removed copy to restore.
    const { loaded, kept } = get(store);
    const pkg = kept.length || !loaded ? await library.packageOf(from.bytes) : null;
    const replaces = get(store).installed.some((e) => e.packageId === pkg?.packageId);
    if (pkg && !replaces && (await promptOverKept(app, pkg, from))) return true;
  } catch (err) {
    toastRefusal(app.toastStore, "Not installed", err);
    return false;
  }
  return startInstall(app, () => store.install(from, { replace: true }));
}

/** Replaces the project's copy with the library's package, which always asks. */
export const replaceFromLibrary = (app, packageId) => startInstall(app, () => app.store.install({ packageId }, { replace: true, awaitApproval: true }));

// Installs what a prompt over kept data shows, with the data of the copy
// `restore`, or fresh with null. It waits for approval.
async function installShown(store, { from, project }, restore) {
  const installed = await store.install(from, { reattachFrom: restore, awaitApproval: true, project });
  store.select(installed.id);
  return installed;
}

/**
 * Approves the version the prompt shows, `meta.ext`, saving `settings` with
 * it. One not installed yet (`meta.kept`) is installed first (installShown);
 * `onInstalled` gets it, whatever becomes of the approval. Resolves as
 * extensionsStore.approve does.
 */
export async function approveShown({ store }, meta, restore, { settings, onInstalled = () => {} } = {}) {
  const { ext, kept = [] } = meta;
  if (!kept.length) return store.approve(ext.id, ext.digest, { settings });
  const installed = await installShown(store, meta, restore);
  onInstalled(installed);
  return store.approve(installed.id, ext.digest, { settings });
}

/** Not now, for a prompt whose extension isn't installed yet: installs what was picked, as approveShown does, and leaves it waiting. */
export async function postpone({ store, toastStore }, meta, restore) {
  try {
    await installShown(store, meta, restore);
  } catch (err) {
    toastRefusal(toastStore, "Not added", err);
  }
}
