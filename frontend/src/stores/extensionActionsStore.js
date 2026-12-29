// The app's extension actions. The logic is in createExtensionActions.js.
import { createExtensionActions } from "./createExtensionActions.js";
import { extensionManifests } from "./extensionManifestsStore.js";

export const extensionActions = createExtensionActions(extensionManifests);
