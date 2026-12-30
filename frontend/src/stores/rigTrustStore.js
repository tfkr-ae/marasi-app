// The app's machine-local rig and Checkpoint script approvals store over the
// service client. Wired to followConnection in connectionStore.js.
import { service } from "../lib/service/index.js";
import { createRigTrustApi } from "./rigTrustApi.js";
import { createRigTrustStore } from "./createRigTrustStore.js";

export const rigTrustStore = createRigTrustStore(createRigTrustApi(service));

// Keep an open Settings → Rigging list current when a rig or Checkpoint script
// is approved or revoked from another client or the CLI.
const refresh = () => {
  rigTrustStore.reload().catch(() => {});
};
service.on("rig.updated", refresh);
service.on("checkpoint.script.updated", refresh);
