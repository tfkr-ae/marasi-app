// What approval.js and toLibrary.js work on, for a component to take as it
// starts: the two stores, what approves interfaces, and its modals and toasts.
import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
import { extensionLibrary } from "../../stores/extensionLibraryStore.js";
import { extensionsStore } from "../../stores/extensionsStore.js";
import { interfaceApprovals } from "../../stores/interfaceApprovalsStore.js";

export const extensionsApp = () => ({ store: extensionsStore, library: extensionLibrary, interfaces: interfaceApprovals, modalStore: getModalStore(), toastStore: getToastStore() });
