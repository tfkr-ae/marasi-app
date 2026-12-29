// What the bridge's parts work with (parts/index.js), for a component to take
// as it starts. A part that needs more of the app adds it here.
import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
import { derived } from "svelte/store";
import { extensionsApi, extensionsStore } from "../../../stores/extensionsStore.js";
import { interfaceApprovals } from "../../../stores/interfaceApprovalsStore.js";
import { interfaceStarts } from "../../../stores/interfaceStartsStore.js";
import { interfaceLogs } from "../../../stores/interfaceLogsStore.js";
import { interfaceStores } from "../../../stores/interfaceStoresStore.js";
import { highlightPalette } from "../../../stores/highlightsStore.js";
import { textScale } from "../../../stores/textSizeStore.js";
import { CopyText, OpenLink, SaveFileAs } from "../../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { shortcutsForInterfaces } from "../../keybindings/app.js";
import { openMenu } from "../../menuSwipe.js";
import { mobile, phoneWidth } from "../../platform.js";
import { service, webViewNetwork } from "../../service/index.js";
import { followerFor } from "../actions.js";
import { themeOf } from "./theme.js";

const theme = derived([modeCurrent, textScale, highlightPalette, phoneWidth], ([light, scale, palette, compact]) => themeOf({ light, scale, palette, compact }));

export const interfaceApp = (modalStore = getModalStore()) => ({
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

  // Closes the web view to all but the service while an interface runs.
  holdNetwork: webViewNetwork.hold,

  // The app's look.
  theme,

  // The app's page: toasts, navigation, files and links. Copying goes through
  // Go: a web view lets a page copy only in a click of its own.
  page: { toastStore: getToastStore(), modalStore, followerFor, copyText: CopyText, saveFile: SaveFileAs, openLink: OpenLink },

  // The researcher's shortcuts.
  shortcuts: shortcutsForInterfaces,

  // The app's gestures, on a phone.
  touch: { mobile, openMenu: () => openMenu(modalStore) },
});
