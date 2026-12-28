// The app's extension actions, following its extensions store. The logic is
// in createExtensionActions.js.
import { createExtensionActions } from "./createExtensionActions.js";
import { extensionsStore } from "./extensionsStore.js";

export const extensionActions = createExtensionActions(extensionsStore);
