// What the bridge's parts work with (parts/index.js), for a component to take
// as it starts. A part that needs more of the app adds it here.
import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
import { extensionsApi, extensionsStore } from "../../../stores/extensionsStore.js";
import { interfaceLogs } from "../../../stores/interfaceLogsStore.js";
import { CopyText, OpenLink, SaveFileAs } from "../../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../../service/index.js";
import { followerFor } from "../actions.js";

export const interfaceApp = () => ({
  // The extension's own routes, events and log.
  extensions: extensionsStore,
  api: extensionsApi,
  service,
  log: interfaceLogs.add,

  // The app's look.

  // The app's page: toasts, navigation, files and links. Copying goes through
  // Go: a web view lets a page copy only in a click of its own.
  page: { toastStore: getToastStore(), modalStore: getModalStore(), followerFor, copyText: CopyText, saveFile: SaveFileAs, openLink: OpenLink },

  // The researcher's shortcuts.
});
