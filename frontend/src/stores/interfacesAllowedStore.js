// Whether interfaces may run in this app. The one place that decides it: the
// tiles, the shortcuts, the pages, the prompt, those that start with the
// project and the Extensions page all read this.
import { derived } from "svelte/store";
import { interfacesMayRun } from "../lib/extensions/interface/mayRun.js";
import { marasiConfig } from "../stores.js";

export const interfacesAllowed = derived(marasiConfig, interfacesMayRun);
