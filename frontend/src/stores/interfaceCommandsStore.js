// The app's rig interface page-scoped ⌘K commands store.
// The logic is in createInterfaceCommands.js.
import { createInterfaceCommands } from "./createInterfaceCommands.js";
import { extensionsStore } from "./extensionsStore.js";
import { projectData } from "./projectData.js";

export const interfaceCommands = createInterfaceCommands();

projectData.register("interfaceCommands", {
  clear: interfaceCommands.clear,
  load: () => {},
});

extensionsStore.subscribe(({ loaded, installed }) => {
  if (!loaded) return;
  interfaceCommands.prune(new Set(installed.filter((e) => e.status === "enabled").map((e) => e.id)));
});
