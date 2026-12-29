// The interfaces approved on this device. The logic is in createInterfaceApprovals.js.
import { derived } from "svelte/store";
import { ApproveInterface, ReviewInterface } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createInterfaceApprovals } from "./createInterfaceApprovals.js";
import { extensionsStore } from "./extensionsStore.js";
import { interfacesAllowed } from "./interfacesAllowedStore.js";

export const interfaceApprovals = createInterfaceApprovals(extensionsStore, { review: ReviewInterface, approve: ApproveInterface }, interfacesAllowed);

let read = "";
/**
 * Whether the approval of the selected extension's interface said that it
 * starts with the project (`agreed`): true until that is read, as for most.
 */
export const selectedAgreed = derived(
  [extensionsStore, interfaceApprovals],
  ([{ selected }, approvals], set) => {
    if (!selected?.manifest) return;
    const now = [selected.id, selected.digest, selected.status, selected.permissions, approvals].join(" ");
    if (now === read) return;
    if (!read.startsWith(selected.id)) set(true);
    read = now;
    interfaceApprovals.agreed(selected).then(
      (agreed) => read === now && set(agreed),
      (err) => {
        console.error("Reading whether an interface starts failed:", err);
        if (read === now) set(false);
      },
    );
  },
  true,
);
