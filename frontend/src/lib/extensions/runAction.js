// Running an Extension action: its input, the question a `confirm` one asks,
// and where its result goes. A researcher still on the page it started from
// is taken to the result; one who left hears that it is still running, then
// gets the result as a toast with Show, even after coming back. actions.js
// binds it to the app.
import { get } from "svelte/store";
import { plural } from "../ledger/counts.js";
import { confirmModal } from "../modals.js";
import { showToast, toastDone, toastJump } from "../toasts.js";
import { MAX_ITEMS, TOO_MANY } from "./actionItems.js";
import { ownRefusal, shortName, toastRefusal } from "./extensionText.js";
import { toResult } from "./openTarget.js";

const NOUNS = { pair: "request", finding: "finding", test_case: "test case" };

// Toasts a result with Show, which goes to it in the project it is from: the
// toast closes once that project is left.
function toastResult({ extensions, toastStore, at }, text, show) {
  let toast = null;
  let unfollow = () => {};
  const callback = ({ status }) => status === "closed" && unfollow();
  toast = toastJump(toastStore, text, "Show", show, { callback });
  unfollow = extensions.subscribe(() => {
    if (!at.live()) toastStore.close(toast);
  });
  if (!at.live()) unfollow();
}

/**
 * Runs `action` of `extension` (an item's, see actionItems.js) on
 * `selection`, in Marasi's shape: `{ ids }` or a query selection; null for
 * the project. Never rejects.
 *
 * - `extensions` is the extensions store.
 * - `resolve(selection, max)` gives a selection's ids (selectionIds).
 * - `path` is a store of the open page's path.
 * - `follow(open, still)` goes to a result (createFollower).
 * - `toastStore` and `modalStore` are Skeleton's.
 */
export async function runAction(
  { extension, action },
  selection,
  { extensions, resolve, path, follow, canOpenInterface = () => true, toastStore, modalStore },
) {
  const from = get(path);
  const { project } = get(extensions);
  const at = extensions.bind();
  const say = (text) => `${shortName(extension.name)}: ${text}`;

  function ask(count) {
    const on = count === null ? "the project" : plural(count, NOUNS[action.on]);
    return new Promise((response) =>
      modalStore.trigger(confirmModal({ title: `${action.label}?`, body: `Run on ${on}`, buttonTextConfirm: "Run", response })),
    );
  }
  // The choice was made in this project, over this version of the extension.
  function changed() {
    const now = get(extensions);
    if (now.project?.token !== project?.token) return "project_changed";
    return now.installed.find((e) => e.id === extension.id)?.digest === extension.digest ? null : "rig_changed";
  }

  let running = false;
  let left = false;
  const sayRunning = () => toastDone(toastStore, say(`${action.label} is still running`));
  const unfollow = path.subscribe((now) => {
    if (left || now === from) return;
    left = true;
    if (running) sayRunning();
  });
  try {
    const ids = action.on === "project" ? null : await resolve(selection, MAX_ITEMS);
    if (ids?.length > MAX_ITEMS) return void toastDone(toastStore, TOO_MANY);
    if (ids?.length === 0) return void toastDone(toastStore, `No ${NOUNS[action.on]}s to run on`);
    // The question would wait behind the modal.
    if (action.confirm && get(modalStore).length) return void toastDone(toastStore, "Close the dialog first");
    if (action.confirm && !(await ask(ids && ids.length))) return;
    const code = changed();
    if (code) throw { code };

    running = true;
    if (left) sayRunning();
    const input = ids ? { type: action.on, ids } : { type: "project" };
    const answer = await extensions.callRoute(extension.id, action.route, input, { onAnswer: () => (running = false) });

    const { message, open: parsedOpen } = toResult(answer);
    const open = parsedOpen?.type === "interface" && !canOpenInterface(extension.id) ? null : parsedOpen;
    // A modal opened since is something else the researcher is doing.
    const still = () => !left && !get(modalStore).length;
    const followed = open && still() && (await follow(open, still, { rigId: extension.id }));
    const text = say(message || `${action.label} finished`);
    if (open && !followed) toastResult({ extensions, toastStore, at }, text, () => follow(open, undefined, { rigId: extension.id }));
    else if (message || !open) toastDone(toastStore, text);
  } catch (err) {
    const own = ownRefusal(err);
    if (own?.message) showToast(toastStore, "error", say(own.message));
    else toastRefusal(toastStore, say(`${action.label} failed`), err);
  } finally {
    unfollow();
  }
}
