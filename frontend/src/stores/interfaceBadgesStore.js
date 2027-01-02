// The app's rig interface rail badges over live rig.event ("badge") and
// marasi.ui.set_badge. No server-side fetch or replay on reconnect.
// The logic is in createInterfaceBadges.js.
import { service } from "../lib/service/index.js";
import { createInterfaceBadges } from "./createInterfaceBadges.js";
import { extensionsStore } from "./extensionsStore.js";
import { projectData } from "./projectData.js";

export const interfaceBadges = createInterfaceBadges();

projectData.register("interfaceBadges", {
  clear: interfaceBadges.clear,
  load: () => {},
});

service.on("rig.event", interfaceBadges.onEvent);

extensionsStore.subscribe(({ loaded, installed }) => {
  if (!loaded) return;
  interfaceBadges.prune(new Set(installed.filter((e) => e.status === "enabled").map((e) => e.id)));
});
