// The question asked before a launch or an Armory run that leaves the open
// project's scope. Marasi decides what is out of scope and never holds a
// request back for it, so this only warns. Each reads an answer and gives
// {title, body}, or null when there is nothing to ask: all in scope, scope
// switched off, or a Marasi too old to say.
import { readableRule } from "./compass/scopeRules.js";

const URL_LENGTH = 120;
const shortURL = (url) => (url.length > URL_LENGTH ? `${url.slice(0, URL_LENGTH)}…` : url);

// Why Marasi didn't check every URL of a run (its incomplete_reason).
const INCOMPLETE = {
  request_limit: "The run is too large to check in full.",
  time_limit: "The run is too large to check in full.",
  wordlist_error: "A wordlist couldn't be read.",
  template_error: "The template couldn't be filled in.",
};

const because = (rule) => (rule ? `excluded by ${readableRule(rule).text}` : "no rule includes it");

/** The question for a launch, from the scope store's `check`. */
export function launchWarning(check) {
  if (!check?.scopeEnabled || check.inScope) return null;
  return { title: "Launch out of scope?", body: `${shortURL(check.testedUrl)} is out of scope: ${because(check.rule)}.` };
}

/** The question for a launch whose scope check failed. */
export const UNCHECKED_LAUNCH = Object.freeze({ title: "Launch without a scope check?", body: "The scope check failed." });

/** The question for an Armory run, from armoryApi's toRunScope. */
export function runWarning(scope) {
  if (!scope?.enabled || (scope.complete && !scope.outOfScope)) return null;
  const partial = scope.complete ? "" : (INCOMPLETE[scope.reason] ?? "Not every URL was checked.");
  if (!scope.outOfScope) return { title: "Start without a full scope check?", body: partial };
  const [first] = scope.examples;
  const example = first ? `${shortURL(first.url)} (${because(first.rule)})` : "";
  let found;
  if (scope.complete && scope.checked === 1 && example) found = `The run goes to ${example}.`;
  else {
    const count = scope.outOfScope.toLocaleString("en-US");
    const one = scope.outOfScope === 1;
    const which = scope.complete ? `${count} of ${scope.checked.toLocaleString("en-US")} URLs` : `At least ${count} ${one ? "URL" : "URLs"}`;
    found = `${which} ${one ? "is" : "are"} out of scope${example ? `, ${one ? "" : "such as "}${example}` : ""}.`;
  }
  return { title: "Start out of scope?", body: [found, partial].filter(Boolean).join(" ") };
}
