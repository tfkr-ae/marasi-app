import { withContentLength } from "./contentLength.js";
import { compact, prettifyToRead, prettifyToSend } from "./formatters.js";
import { compactTemplate, prettifyTemplate, withTemplateLength } from "./template.js";

/** What the worker can do to a body, by name. */
export const JOBS = { prettify: prettifyToRead, prettifyToSend, compact, prettifyTemplate, compactTemplate };

/**
 * Whether `job` would change `body`: what the pane's button is offered by.
 * It does the job, so it can't answer other than pressing the button does.
 */
export const wouldChange = (job, body, format) => JOBS[job](body, format) !== body;

/** What a job on a text to send does to the head of a message whose body it changed: (head, before, after) to the head. */
export const HEADS = {
  prettifyToSend: withContentLength,
  compact: withContentLength,
  prettifyTemplate: withTemplateLength,
  compactTemplate: withTemplateLength,
};
