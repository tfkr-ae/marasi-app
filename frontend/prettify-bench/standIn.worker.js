// The app's worker with the stand-in added to its formatters.
import "../src/lib/prettify/worker.js";
import { addStandIn } from "./standIn.js";

addStandIn();
