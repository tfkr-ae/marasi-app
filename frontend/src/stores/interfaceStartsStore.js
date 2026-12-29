// The interfaces that start with the project here. The logic is in createInterfaceStarts.js.
import { InterfaceStarts, SetInterfaceStart } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createInterfaceStarts } from "./createInterfaceStarts.js";

export const interfaceStarts = createInterfaceStarts({ read: InterfaceStarts, turn: SetInterfaceStart });
