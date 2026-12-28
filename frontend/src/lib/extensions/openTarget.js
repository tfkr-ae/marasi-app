// Following an extension's `open`: what an Extension action's result, or a
// `notify` event, asks to show. openResult.js binds it to the app. Plain
// functions over their dependencies, so they load under node.
import { isSuperseded } from "../service/errors.js";
import { openPair } from "../serviceLog.js";
import { orNull, NO_BODIES } from "../../stores/trafficApi.js";
import { toastError, toastWarning } from "../toasts.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ROUTES = { pair: "/traffic", finding: "/finding", test_case: "/test-case", launchpad: "/launchpad" };
const NOUNS = { pair: "request", finding: "finding", test_case: "test case", launchpad: "launchpad" };

/**
 * `{ message, open }` of what an extension returned, which can be anything:
 * a part that isn't in the documented form, such as an `open` with a web
 * address, is "" or null.
 */
export function toResult(value) {
  const message = typeof value?.message === "string" && value.message.trim() ? value.message : "";
  const { type, id, query } = value?.open ?? {};
  let open = null;
  if (type === "query" && typeof query === "string" && query.trim()) open = { type, query };
  else if (Object.hasOwn(ROUTES, type ?? "") && typeof id === "string" && UUID.test(id)) open = { type, id: id.toLowerCase() };
  return { message, open };
}

/**
 * Returns `follow(open, still)`, which goes to `open` (toResult's) or says
 * that it no longer exists. `still` is asked just before leaving the page:
 * a false answer goes nowhere. Resolves to false only then.
 *
 * `client` is the service client, `goto(path)` changes page, and `ledger`
 * and `logbook` are those stores.
 */
export function createFollower({ client, goto, ledger, logbook, toastStore }) {
  const gone = (type) => toastWarning(toastStore, `That ${NOUNS[type]} no longer exists`);

  async function go({ type, id, query }, still) {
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
    const kind = type === "test_case" ? "testCase" : type;
    if (found && (type === "finding" || type === "test_case")) await logbook.reload(kind, id);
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

  return async function follow(open, still = () => true) {
    try {
      return await go(open, still);
    } catch (err) {
      if (!isSuperseded(err)) {
        console.error("Opening an extension's result failed:", err);
        toastError(toastStore, "Failed to open the result");
      }
      return true;
    }
  };
}
