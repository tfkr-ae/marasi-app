// The app's way to run an Extension action and to go to what an extension
// asks to open. The logic is in runAction.js and openTarget.js.
import { derived, get } from "svelte/store";
import { page } from "$app/stores";
import { extensionInterfaces } from "../../stores/extensionInterfacesStore.js";
import { extensionsStore } from "../../stores/extensionsStore.js";
import { interfaceFocus } from "../../stores/interfaceFocusStore.js";
import { ledgerStore } from "../../stores/ledgerStore.js";
import { logbookStore } from "../../stores/logbookStore.js";
import { selectionIds } from "../../stores/selectionIds.js";
import { goToRoute } from "../navigation.js";
import { service } from "../service/index.js";
import { createFollower } from "./openTarget.js";
import { runAction } from "./runAction.js";

const path = derived(page, ($page) => $page.url.pathname);
const canOpenInterface = (id) => get(extensionInterfaces).some((entry) => entry.id === id);

/** `follow(open, still?, options?)`: goes to toResult's `open`, or toasts that it is gone. */
export const followerFor = (toastStore, modalStore = null) =>
  createFollower({
    client: service,
    goto: goToRoute,
    ledger: ledgerStore,
    logbook: logbookStore,
    toastStore,
    modalStore,
    extensions: extensionsStore,
    interfaces: extensionInterfaces,
    focus: interfaceFocus,
  });

/**
 * Runs a menu's `{ type: "extension", extension, action }` on `selection`
 * (Marasi's shape; null for the project).
 */
export function runExtensionAction(chosen, selection, { toastStore, modalStore }) {
  return runAction(chosen, selection, {
    extensions: extensionsStore,
    resolve: (picked, max) => selectionIds(service, picked, max),
    path,
    follow: followerFor(toastStore),
    canOpenInterface,
    toastStore,
    modalStore,
  });
}
