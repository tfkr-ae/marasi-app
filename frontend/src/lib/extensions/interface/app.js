// What the bridge's parts work with (parts/index.js), for a component to take
// as it starts. A part that needs more of the app adds it here.
import { modeCurrent } from "@skeletonlabs/skeleton";
import { derived } from "svelte/store";
import { extensionsApi, extensionsStore } from "../../../stores/extensionsStore.js";
import { interfaceApprovals } from "../../../stores/interfaceApprovalsStore.js";
import { interfaceStarts } from "../../../stores/interfaceStartsStore.js";
import { interfaceLogs } from "../../../stores/interfaceLogsStore.js";
import { interfaceStores } from "../../../stores/interfaceStoresStore.js";
import { highlightPalette } from "../../../stores/highlightsStore.js";
import { textScale } from "../../../stores/textSizeStore.js";
import { shortcutsForInterfaces } from "../../keybindings/app.js";
import { phoneWidth } from "../../platform.js";
import { service } from "../../service/index.js";
import { themeOf } from "./theme.js";

const theme = derived([modeCurrent, textScale, highlightPalette, phoneWidth], ([light, scale, palette, compact]) => themeOf({ light, scale, palette, compact }));

export const interfaceApp = () => ({
  // The extension's own routes, events and log.
  extensions: extensionsStore,
  api: extensionsApi,
  service,
  log: interfaceLogs.add,

  // What keeps the persisted stores.
  stores: interfaceStores,

  // Whether it may run on this device (InterfacePage).
  approvals: interfaceApprovals,
  // The guard of those that can start by themselves (InterfacePage).
  starts: interfaceStarts,

  // The app's look.
  theme,

  // The app's page: toasts, navigation, files and links.

  // The researcher's shortcuts.
  shortcuts: shortcutsForInterfaces,
});
