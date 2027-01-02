// Following an extension's `open`: what an Extension action's result, or a
// `notify` event, asks to show. actions.js binds it to the app. Plain
// functions over their dependencies, so they load under node.
import { get } from "svelte/store";
import { isSuperseded } from "../service/errors.js";
import { openPair } from "../serviceLog.js";
import { TARGET_KINDS } from "../../stores/createLogbookStore.js";
import { orNull, NO_BODIES } from "../../stores/trafficApi.js";
import { toastError, toastWarning } from "../toasts.js";
import { interfacePath } from "./interface/route.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ROUTES = { pair: "/traffic", finding: "/finding", test_case: "/test-case", launchpad: "/launchpad" };
const NOUNS = { pair: "Pair", finding: "Finding", test_case: "Test case", launchpad: "Launchpad" };
const isPlain = (value) =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

/**
 * `{ message, open }` of what an extension returned, which can be anything:
 * a part that isn't in the documented form, such as an `open` with a web
 * address or an `interface` target with extra fields, is "" or null.
 */
export function toResult(value) {
  const message = typeof value?.message === "string" && value.message.trim() ? value.message : "";
  const raw = value?.open;
  let open = null;
  if (isPlain(raw)) {
    const { type, id, query } = raw;
    if (type === "query" && typeof query === "string" && query.trim()) {
      open = { type, query };
    } else if (Object.hasOwn(ROUTES, type ?? "") && typeof id === "string" && UUID.test(id)) {
      open = { type, id: id.toLowerCase() };
    } else if (type === "interface") {
      // Strictly mirror marasi's ParseExtensionActionResult: only `type` and
      // optional non-blank string `focus` are allowed (no id/rig_id/target).
      const keys = Object.keys(raw);
      if (keys.every((key) => key === "type" || key === "focus")) {
        if (!Object.hasOwn(raw, "focus")) {
          open = { type };
        } else if (typeof raw.focus === "string" && raw.focus.trim()) {
          open = { type, focus: raw.focus };
        }
      }
    }
  }
  return { message, open };
}

/**
 * Returns `follow(open, still, options)`, which goes to `open` (toResult's)
 * or says that it is not found. `still` is asked just before leaving the page:
 * a false answer goes nowhere. Resolves to false only then.
 *
 * `client` is the service client, `goto(path)` changes page, `ledger` and
 * `logbook` are those stores, `interfaces` is `extensionInterfaces` (empty
 * when disabled on iOS), and `focus` is `interfaceFocus`.
 */
export function createFollower({ client, goto, ledger, logbook, toastStore, interfaces, focus }) {
  const gone = (type) => toastWarning(toastStore, `${NOUNS[type]} not found`);

  async function go(open, still, { rigId } = {}) {
    const { type, id, query } = open;
    if (type === "interface") {
      if (!rigId || !interfaces) return true;
      if (!get(interfaces).some((entry) => entry.id === rigId)) return true;
      if (!still()) return false;
      if (open.focus) focus?.deliver(rigId, open.focus);
      await goto(interfacePath(rigId));
      return true;
    }
    if (type === "query") {
      if (!still()) return false;
      await goto("/ledger");
      ledger.setQueryText(query);
      ledger.runQuery(query);
      return true;
    }
    const link = client.bind();
    const found = await orNull(link.get(`${ROUTES[type]}/${id}`, type === "pair" ? NO_BODIES : undefined));
    // The extension may just have made it, before its event is here.
    const kind = TARGET_KINDS[type];
    if (found && kind) await logbook.reload(kind, id);
    if (!still()) return false;
    if (!found) gone(type);
    else if (type === "launchpad") await goto(`/launchpad?id=${id}`);
    else if (type === "pair") {
      const onError = (message) => toastError(toastStore, message);
      if (!(await openPair({ RequestID: id }, { pairNumber: () => found.number, goto, ledger, onError }))) gone(type);
    } else {
      await goto("/logbook");
      logbook.open(kind, id);
    }
    return true;
  }

  return async function follow(open, still = () => true, options = {}) {
    try {
      return await go(open, still, options);
    } catch (err) {
      if (!isSuperseded(err)) {
        console.error("Opening an extension's result failed:", err);
        toastError(toastStore, "Failed to open the result");
      }
      return true;
    }
  };
}
