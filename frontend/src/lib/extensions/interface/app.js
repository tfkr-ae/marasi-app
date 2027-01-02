// What the bridge's parts work with (parts/index.js), for a component to take
// as it starts. A part that needs more of the app adds it here.
import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
import { derived } from "svelte/store";
import { extensionsApi, extensionsStore } from "../../../stores/extensionsStore.js";
import { interfaceApprovals } from "../../../stores/interfaceApprovalsStore.js";
import { interfaceBadges } from "../../../stores/interfaceBadgesStore.js";
import { interfaceCommands } from "../../../stores/interfaceCommandsStore.js";
import { interfaceFocus } from "../../../stores/interfaceFocusStore.js";
import { interfaceStarts } from "../../../stores/interfaceStartsStore.js";
import { interfaceLogs } from "../../../stores/interfaceLogsStore.js";
import { interfaceStores } from "../../../stores/interfaceStoresStore.js";
import { highlightPalette } from "../../../stores/highlightsStore.js";
import { textScale } from "../../../stores/textSizeStore.js";
import { marasiConfig, paneWrap, prettify as prettifyPrefs } from "../../../stores.js";
import { rigContract } from "../../autocomplete/contract.js";
import { CopyText, OpenFile, OpenLink, SaveFileAs } from "../../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { shortcutsForInterfaces } from "../../keybindings/app.js";
import { diffInWorker } from "../../launchpad/diffInWorker.js";
import { openMenu } from "../../menuSwipe.js";
import { chefShown, mobile, phoneWidth } from "../../platform.js";
import { prettify } from "../../prettify/client.js";
import { service } from "../../service/index.js";
import { sendToChef } from "../../tools/cyberchef/sendAction.js";
import { followerFor } from "../actions.js";
import { registerInterfaceBack } from "./back.js";
import { themeOf } from "./theme.js";
import { interfaceViews } from "./views.js";

const theme = derived(
  [modeCurrent, textScale, highlightPalette, phoneWidth, mobile, marasiConfig, prettifyPrefs, paneWrap],
  ([light, scale, palette, compact, isMobile, config, pretty, wrap]) =>
    themeOf({
      light,
      scale,
      palette,
      compact,
      mobile: isMobile,
      editorPrefs: {
        wrap_mode: config?.WrapMode,
        prettify_request: pretty?.request,
        prettify_response: pretty?.response,
        wrap_request: wrap?.request,
        wrap_response: wrap?.response,
      },
    }),
);

export const interfaceApp = (modalStore = getModalStore()) => ({
  // The extension's own routes, events and log.
  extensions: extensionsStore,
  api: extensionsApi,
  service,
  log: interfaceLogs.add,
  apiLevel: () => rigContract.current().apiLevel,
  highlights: highlightPalette,

  // What keeps the persisted stores.
  stores: interfaceStores,

  // Whether it may run on this device (InterfacePage).
  approvals: interfaceApprovals,
  // Whether it starts by itself (InterfacePage).
  starts: interfaceStarts,

  // Where it runs.
  views: interfaceViews,

  // The app's look.
  theme,

  // The app's page: toasts, navigation, files, confirmations, prettify and links.
  // Copying goes through Go: a web view lets a page copy only in a click of its own.
  page: {
    toastStore: getToastStore(),
    modalStore,
    followerFor,
    copyText: CopyText,
    saveFile: SaveFileAs,
    openFile: OpenFile,
    openLink: OpenLink,
    prettify,
    diff: diffInWorker,
    chefShown,
    sendToCyberChef: sendToChef,
  },

  // Mobile step-back (Android Back).
  back: { register: registerInterfaceBack },

  // Focus delivery (open: { type: "interface", focus }), rail tile badges, and page-scoped ⌘K commands.
  focus: interfaceFocus,
  badges: interfaceBadges,
  commands: interfaceCommands,

  // The researcher's shortcuts.
  shortcuts: shortcutsForInterfaces,

  // The app's gestures, on a phone.
  touch: { mobile, openMenu: () => openMenu(modalStore) },
});
