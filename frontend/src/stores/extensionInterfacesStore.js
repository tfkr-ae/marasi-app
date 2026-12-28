// The app's extension interfaces. The logic is in createExtensionInterfaces.js.
import { createExtensionInterfaces } from "./createExtensionInterfaces.js";
import { extensionManifests } from "./extensionManifestsStore.js";
import { interfacesAllowed } from "./interfacesAllowedStore.js";

export const extensionInterfaces = createExtensionInterfaces(extensionManifests, interfacesAllowed);
