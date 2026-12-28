// The app's Routes tab store: createExtensionRoutes.js over the extensions
// store. It reads nothing itself, and forgets its inputs and results with
// the project.
import { createExtensionRoutes } from "./createExtensionRoutes.js";
import { extensionsStore } from "./extensionsStore.js";
import { projectData } from "./projectData.js";

export const extensionRoutes = createExtensionRoutes(extensionsStore.callRoute);

projectData.register("extensionRoutes", { clear: extensionRoutes.clear, load: () => {} });
