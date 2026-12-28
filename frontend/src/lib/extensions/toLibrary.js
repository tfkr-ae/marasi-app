// Saving an extension in the library: a picked package file, or the
// project's copy of one. `app` is as in approval.js.
import { toastDone } from "../toasts.js";
import { toastRefusal } from "./extensionText.js";

async function add({ toastStore }, send) {
  try {
    const { name, version } = await send();
    toastDone(toastStore, `${name} ${version} added to library`);
    return true;
  } catch (err) {
    toastRefusal(toastStore, "Not added", err);
    return false;
  }
}

/**
 * Saves a picked file, whose bytes `read` resolves to, on the instance it was
 * picked for: `place` (extensionsStore.place), which a reconnect doesn't leave.
 * Resolves to whether it was saved.
 */
export function addFileToLibrary(app, read, place = app.store.place()) {
  return add(app, async () => {
    const bytes = await read();
    return place.run((at) => app.library.addFile(bytes, { at }));
  });
}

/** Saves the project's copy of `ext`. */
export const addInstalledToLibrary = (app, ext) => add(app, () => app.library.addInstalled(ext.id));
