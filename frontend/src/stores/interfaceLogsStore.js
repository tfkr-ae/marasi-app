// The app's interface logs. The logic is in createInterfaceLogs.js.
import { createInterfaceLogs } from "./createInterfaceLogs.js";
import { projectData } from "./projectData.js";

export const interfaceLogs = createInterfaceLogs();

projectData.register("interfaceLogs", { clear: interfaceLogs.clear, load: () => {} });
