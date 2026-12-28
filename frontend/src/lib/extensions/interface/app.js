// What the bridge's parts work with (parts/index.js), for a component to take
// as it starts. A part that needs more of the app adds it here.
import { extensionsApi, extensionsStore } from "../../../stores/extensionsStore.js";
import { interfaceApprovals } from "../../../stores/interfaceApprovalsStore.js";
import { interfaceLogs } from "../../../stores/interfaceLogsStore.js";
import { service } from "../../service/index.js";

export const interfaceApp = () => ({
  // The extension's own routes, events and log.
  extensions: extensionsStore,
  api: extensionsApi,
  service,
  log: interfaceLogs.add,

  // Whether it may run on this device (InterfacePage).
  approvals: interfaceApprovals,

  // The app's look.

  // The app's page: toasts, navigation, files and links.

  // The researcher's shortcuts.
});
