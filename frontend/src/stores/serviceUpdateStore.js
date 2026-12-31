// The service update store (serviceUpdate.js), bound to the app's service
// client and connection store.
import { service } from "../lib/service/index.js";
import { connectionStore } from "./connectionStore.js";
import { interfaceStores } from "./interfaceStoresStore.js";
import { toolDocuments } from "../lib/tools/documents.js";
import { createServiceUpdateApi } from "./serviceUpdateApi.js";
import { createServiceUpdateStore, followConnection, SERVICE_UPDATE_EVENTS } from "./serviceUpdate.js";

export { serviceUpdateToast, SERVICE_UPDATE_EVENTS } from "./serviceUpdate.js";

export const serviceUpdateStore = createServiceUpdateStore(
  createServiceUpdateApi(service, {
    beforeInstall: () =>
      Promise.all([toolDocuments.saveBeforeLeaving(), interfaceStores.saveBeforeLeaving()]),
  }),
);

for (const name of SERVICE_UPDATE_EVENTS) service.on(name, (data) => serviceUpdateStore.onEvent(name, data));

followConnection(connectionStore, serviceUpdateStore, { waitForLoaded: true });
