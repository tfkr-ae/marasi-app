// The running extensions' manifests, following the app's extensions store. The
// logic is in createExtensionManifests.js.
import { createExtensionManifests } from "./createExtensionManifests.js";
import { extensionsStore } from "./extensionsStore.js";

export const extensionManifests = createExtensionManifests(extensionsStore);
