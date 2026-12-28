// The app's extension interfaces. The logic is in createExtensionInterfaces.js.
import { createExtensionInterfaces } from "./createExtensionInterfaces.js";
import { extensionManifests } from "./extensionManifestsStore.js";

export const extensionInterfaces = createExtensionInterfaces(extensionManifests);
