// What an interface can do outside its own page: show a toast, take the
// researcher to an item, copy, save a file, and open a clicked link.
//
// "Straight after a click or key press" is `mount.wasUsed()`: the browser's
// own mark that the researcher used the interface in the last few seconds
// (relay.js), which no code in the interface can set. It says nothing of what
// they meant. A hostile interface can wait for any click and then copy, open
// a save dialog or follow a link of its choice. So a file still goes through
// the save dialog, and a link through the prompt unless the extension was
// approved to send data out.
import { get } from "svelte/store";
import { encodeBase64Bytes, encodeUtf8 } from "../../../service/bytes.js";
import { showToast, toastError, TOAST_KINDS } from "../../../toasts.js";
import { exfiltrates, shortName } from "../../extensionText.js";
import { toResult } from "../../openTarget.js";
import { fileNameOf, webAddress } from "../address.js";
import { refuse } from "../refusal.js";
import { createToaster } from "../toaster.js";

/** How long until the next link opens by itself, so a click can't open a pile of them. */
const NEXT_LINK_MS = 1000;
/** As much of a message as a toast could show. */
const MAX_TOAST = 500;

// By mount: its toaster, its link prompt, and when it last opened a link.
const states = new WeakMap();
function stateOf(mount) {
  if (!states.has(mount)) states.set(mount, { toaster: createToaster(mount.app.page.toastStore), prompt: null, linkAt: -Infinity });
  return states.get(mount);
}

const modalOpen = (mount) => get(mount.app.page.modalStore).length > 0;
let saving = false;

async function used(mount, what) {
  if (!(await mount.wasUsed()) || !mount.isShown()) throw refuse("needs_click", `${what} works only straight after a click or key press`);
}

function bytesOf(data) {
  if (typeof data === "string") return encodeUtf8(data);
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  throw refuse("invalid_argument", "data must be a text or a Uint8Array");
}

function toast(mount, message, kind) {
  if (typeof message !== "string" || !message.trim()) throw refuse("invalid_argument", "message must be a text");
  if (kind != null && !TOAST_KINDS.includes(kind)) throw refuse("invalid_argument", `kind must be one of ${TOAST_KINDS.join(", ")}`);
  // Named, so it doesn't pass for the app's own.
  showToast(stateOf(mount).toaster, kind ?? "neutral", `${shortName(mount.extension().name)}: ${message.trim().slice(0, MAX_TOAST)}`);
}

async function open(mount, target) {
  const { open: to } = toResult({ open: target });
  if (!to) throw refuse("invalid_argument", "The target must be a pair, finding, test_case or launchpad with its id, or a query");
  const { toaster } = stateOf(mount);
  // Not from a hidden page, nor from under a dialog.
  const still = () => mount.isShown() && !modalOpen(mount);
  if (!still() || !(await mount.app.page.followerFor(toaster)(to, still))) throw refuse("not_shown", "ui.open works only while the interface is on screen");
}

async function copy(mount, text) {
  if (typeof text !== "string") throw refuse("invalid_argument", "text must be a text");
  await used(mount, "ui.copy");
  await mount.app.page.copyText(text);
}

async function saveFile(mount, name, data) {
  if (typeof name !== "string") throw refuse("invalid_argument", "name must be a text");
  const bytes = bytesOf(data);
  await used(mount, "ui.save_file");
  if (saving) throw refuse("busy", "Another file is being saved");
  saving = true;
  try {
    // Only whether: the path is none of the interface's business.
    return Boolean(await mount.app.page.saveFile("Save File", fileNameOf(name), "", "", encodeBase64Bytes(bytes)));
  } finally {
    saving = false;
  }
}

async function followLink(mount, href) {
  const address = webAddress(href);
  if (!address) throw refuse("invalid_argument", "Only a whole http or https address opens");
  await used(mount, "A link");
  const { modalStore, openLink, copyText } = mount.app.page;
  if (modalOpen(mount)) throw refuse("busy", "A dialog is open");
  const state = stateOf(mount);
  const { name, permissions } = mount.extension() ?? { permissions: [] };
  if (!name) return;
  if (!exfiltrates(permissions)) {
    state.prompt = { type: "component", component: "OpenLink", meta: { address, name, openLink, copyText } };
    modalStore.trigger(state.prompt);
    return;
  }
  if (Date.now() - state.linkAt < NEXT_LINK_MS) throw refuse("busy", "A link was just opened");
  state.linkAt = Date.now();
  await openLink(address).catch((err) => toastError(state.toaster, "Link not opened", err));
}

export const page = {
  operations: {
    "ui.toast": { permission: null, run: toast },
    "ui.open": { permission: "ui:navigate", run: open },
    "ui.copy": { permission: null, run: copy },
    "ui.save_file": { permission: null, run: saveFile },
    // What the SDK sends for a clicked link; it offers no method for it.
    "ui.link": { permission: null, run: followLink },
  },
  start: (mount) => () => {
    const state = states.get(mount);
    state?.toaster.stop();
    if (state?.prompt) mount.app.page.modalStore.update((queue) => queue.filter((modal) => modal !== state.prompt));
  },
};
