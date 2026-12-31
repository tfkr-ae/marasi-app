// The app's Extension library: createExtensionLibrary.js over the extensions
// store. The page that shows it reads it (`watch`), so a load reads nothing
// unless one does. Live `rig.library.*` events keep watched packages and any
// matching installed rig current across clients.
import { service } from "../lib/service/index.js";
import { createExtensionLibrary } from "./createExtensionLibrary.js";
import { extensionsApi, extensionsStore } from "./extensionsStore.js";
import { projectData } from "./projectData.js";

export const extensionLibrary = createExtensionLibrary(extensionsApi, extensionsStore);

projectData.register("extensionLibrary", { clear: extensionLibrary.clear, load: extensionLibrary.resync });

for (const name of ["rig.library.added", "rig.library.updated"]) {
  service.on(name, extensionLibrary.onLibraryChanged);
}
service.on("rig.library.removed", extensionLibrary.onLibraryRemoved);
service.on("rig.library.settings.updated", extensionLibrary.onLibrarySettingsUpdated);
