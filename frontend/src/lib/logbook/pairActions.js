// Runs the Logbook pair menu's actions (pairMenu.js) on one linked pair:
// Send to Launchpad and the Finding and Test case links through the Ledger
// store's bulk methods, as Armory's row menu does (armory/rowMenu.js), and
// the copies and tools from what its panes show, else its full read. Toasts say what happened.
import { goToRoute } from "../navigation.js";
import { runArmoryAction, pairTarget } from "../armory/rowMenu.js";
import { ledgerStore } from "../../stores/ledgerStore";
import { launchpadStore } from "../../stores/launchpadStore";
import { BROWSER_VIEW_COPIED, browserViewURL } from "../browserView.js";
import { addPairToDrawing } from "../tools/addToDrawing.js";
import { sendPairToChef } from "../tools/cyberchef/sendAction.js";
import { UNTITLED_LAUNCHPAD } from "../launchpad/format.js";
import { copyWithToast, toastDone, toastError, toastJump } from "../toasts.js";
import { runExtensionAction } from "../extensions/actions.js";
import { newRecord } from "./recordEditor.js";
import { copyText } from "./pairMenu.js";

const COPIED = { url: "Copied URL", curl: "Copied as cURL", request: "Copied request", response: "Copied response" };

// [the failure toast, the success toast] of each store action.
function storeToasts(toastStore) {
  const jump = (message, launchpadId) =>
    toastJump(toastStore, message, "Jump to Launchpad", () => goToRoute(`/launchpad?id=${launchpadId}`));
  const done = (message) => toastDone(toastStore, message);
  return {
    "new-launchpad": ["Failed to create a launchpad", ({ launchpadId }) => jump("Sent to a new launchpad", launchpadId)],
    "add-to-launchpad": [
      "Failed to add to the launchpad",
      ({ count, launchpadId, name }) => count && jump(`Added to "${name || UNTITLED_LAUNCHPAD}"`, launchpadId),
    ],
    "new-finding": ["Failed to open a new finding", () => {}],
    "new-test-case": ["Failed to open a new test case", () => {}],
    "link-finding": ["Failed to link the finding", ({ count, title }) => count && done(`Linked to finding "${title}"`)],
    "unlink-finding": ["Failed to unlink the finding", ({ count, title }) => count && done(`Unlinked from finding "${title}"`)],
    "link-test-case": ["Failed to link the test case", ({ count, title }) => count && done(`Linked to test case "${title}"`)],
    "unlink-test-case": [
      "Failed to unlink the test case",
      ({ count, title }) => count && done(`Unlinked from test case "${title}"`),
    ],
  };
}

/**
 * Runs `action` on `pair` (pairOfDetails), whose full read is `details`.
 * `textFor(side, raw)` is what its pane shows of a side, else `raw`;
 * `openMessages()` opens its Messages modal.
 */
export async function runPairAction(action, { pair, details, textFor, toastStore, modalStore, openMessages = () => {} }) {
  if (!action || !pair) return;
  const copy = (text, message) => {
    if (!text) return toastError(toastStore, "Failed to copy");
    return copyWithToast(toastStore, text, message);
  };
  switch (action.type) {
    case "messages":
      return openMessages();
    case "copy":
      return copy(copyText(action.what, pair, details, textFor), COPIED[action.what]);
    case "browser-view":
      return copy(browserViewURL(pair.ID), BROWSER_VIEW_COPIED);
    case "add-to-drawing":
      return addPairToDrawing(toastStore, pair, action.target);
    case "send-to-chef":
      return sendPairToChef(pair.ID, copyText("request", pair, details, textFor), toastStore, action.target);
    case "extension":
      return runExtensionAction(action, pairTarget(pair).selection, { toastStore, modalStore });
  }
  const toasts = storeToasts(toastStore)[action.type];
  if (!toasts) return;
  const [failed, done] = toasts;
  try {
    const outcome = await runArmoryAction(action, pairTarget(pair), {
      ledger: ledgerStore,
      newRecord: (kind, options) => newRecord(modalStore, kind, options),
    });
    if (action.type === "new-launchpad" || action.type === "add-to-launchpad") {
      launchpadStore.populate().catch((error) => console.error("Refreshing launchpads failed:", error));
    }
    done(outcome);
  } catch (error) {
    toastError(toastStore, failed, error);
  }
}
