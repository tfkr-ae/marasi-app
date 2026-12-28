// The interfaces approved on this device. The logic is in createInterfaceApprovals.js.
import { ApproveInterface, ReviewInterface } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createInterfaceApprovals } from "./createInterfaceApprovals.js";
import { extensionsStore } from "./extensionsStore.js";
import { interfacesAllowed } from "./interfacesAllowedStore.js";

export const interfaceApprovals = createInterfaceApprovals(extensionsStore, { review: ReviewInterface, approve: ApproveInterface }, interfacesAllowed);
