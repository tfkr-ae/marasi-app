// The app's machine settings store over the service client. Wired to
// followConnection in connectionStore.js.
import { service } from "../lib/service/index.js";
import { createMachineSettingsStore } from "./createMachineSettingsStore.js";

export const machineSettingsStore = createMachineSettingsStore(service);

service.on("service.settings.updated", machineSettingsStore.onUpdated);
