// The app's Extension library: createExtensionLibrary.js over the extensions
// store. The page that shows it reads it (`watch`), so a load reads nothing
// unless one does.
import { createExtensionLibrary } from "./createExtensionLibrary.js";
import { extensionsStore } from "./extensionsStore.js";
import { projectData } from "./projectData.js";

export const extensionLibrary = createExtensionLibrary(extensionsStore);

projectData.register("extensionLibrary", { clear: extensionLibrary.clear, load: extensionLibrary.resync });
