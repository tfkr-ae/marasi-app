import { compact, prettify, prettifyToSend } from "./formatters.js";
import { compactTemplate, prettifyTemplate } from "./template.js";

/** What the worker can do to a body, by name. */
export const JOBS = { prettify, prettifyToSend, compact, prettifyTemplate, compactTemplate };
