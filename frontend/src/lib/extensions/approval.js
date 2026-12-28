// The approval prompt (ApprovalModal.svelte, registered as ApproveExtension)
// and the only two ways to it: an install or update started in this client,
// and Review. No event opens it, so what another client installs only shows
// as waiting. `app` is `{store, modalStore, toastStore}`.
import { toastDone, toastError } from "../toasts.js";
import { toastRefusal } from "./extensionText.js";

const openPrompt = ({ modalStore }, ext) => modalStore.trigger({ type: "component", component: "ApproveExtension", meta: { ext } });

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
