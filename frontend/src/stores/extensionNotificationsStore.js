// The app's extension notifications over the service client; +layout.svelte
// gives them its toasts. The logic is in createExtensionNotifications.js.
import { service } from "../lib/service/index.js";
import { createExtensionNotifications } from "./createExtensionNotifications.js";
import { extensionsStore } from "./extensionsStore.js";
import { projectData } from "./projectData.js";

export const extensionNotifications = createExtensionNotifications(service, extensionsStore.call);

projectData.register("extensionNotifications", {
  clear: extensionNotifications.clear,
  load: extensionNotifications.load,
});

service.on("rig.event", extensionNotifications.onEvent);
service.on("client_setting.updated", extensionNotifications.onSettingUpdated);
service.on("client_setting.deleted", extensionNotifications.onSettingDeleted);
