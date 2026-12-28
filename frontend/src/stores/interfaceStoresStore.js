// The app's persisted interface stores. The logic is in createInterfaceStores.js.
import { createInterfaceStores } from "./createInterfaceStores.js";

export const interfaceStores = createInterfaceStores();

// A change made just before the window closes is sent instead of waiting.
globalThis.addEventListener?.("pagehide", () => interfaceStores.flush());
