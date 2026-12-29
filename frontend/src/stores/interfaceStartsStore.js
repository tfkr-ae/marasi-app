// The interfaces that start with the project here. The logic is in createInterfaceStarts.js.
import { readable } from "svelte/store";
import { InterfaceStarts, ReleaseInterface, ReportInterfaces, SetInterfaceStart } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createInterfaceStarts } from "./createInterfaceStarts.js";

const visible = readable(true, (set) => {
  const read = () => set(document.visibilityState === "visible");
  read();
  document.addEventListener("visibilitychange", read);
  return () => document.removeEventListener("visibilitychange", read);
});

// Tells this load of the page from the window's earlier ones, whose last report may come late.
const page = crypto.getRandomValues(new Uint32Array(4)).join("-");

export const interfaceStarts = createInterfaceStarts(
  { read: () => InterfaceStarts(page), report: (starting, running) => ReportInterfaces(page, starting, running), turn: SetInterfaceStart, release: ReleaseInterface },
  visible,
);
