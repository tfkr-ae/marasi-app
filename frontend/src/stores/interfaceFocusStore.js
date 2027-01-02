// The app's interface focus delivery bus. The logic is in createInterfaceFocus.js.
import { createInterfaceFocus } from "./createInterfaceFocus.js";
import { extensionsStore } from "./extensionsStore.js";
import { projectData } from "./projectData.js";

export const interfaceFocus = createInterfaceFocus();

projectData.register("interfaceFocus", {
  clear: interfaceFocus.clear,
  load: () => {},
});

extensionsStore.subscribe(({ loaded, installed }) => {
  if (!loaded) return;
  interfaceFocus.prune(new Set(installed.filter((e) => e.status === "enabled").map((e) => e.id)));
});
