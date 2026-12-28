// The interfaces that start with the project here. The logic is in createInterfaceStarts.js.
import { readable } from "svelte/store";
import { InterfaceStarts, ReportInterfaces, SetInterfaceStart } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createInterfaceStarts } from "./createInterfaceStarts.js";

const visible = readable(true, (set) => {
  const read = () => set(document.visibilityState === "visible");
  read();
  document.addEventListener("visibilitychange", read);
  return () => document.removeEventListener("visibilitychange", read);
});

export const interfaceStarts = createInterfaceStarts({ read: InterfaceStarts, report: ReportInterfaces, turn: SetInterfaceStart }, visible);
