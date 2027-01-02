// What an interface can do outside its own page: show a toast, take the
// researcher to an item, copy, save or open a file, ask a confirmation,
// prettify text off-thread, and open a clicked link.
//
// "Straight after a click or key press" is `mount.wasUsed()`: the browser's
// own mark that the researcher used the interface in the last few seconds
// (relay.js), which no code in the interface can set. It says nothing of what
// they meant. A hostile interface can wait for any click and then copy, open
// a save/open dialog, ask a confirmation, or follow a link of its choice.
// Files go through native pickers, confirmations carry the rig's name, and
// links open only as warned on approval.
import { get } from "svelte/store";
import { askModal } from "../../../modals.js";
import { modalClosed } from "../../../overlayIsolation.js";
import { decodeBase64Bytes, encodeBase64Bytes } from "../../../service/bytes.js";
import { showToast, toastError, TOAST_KINDS } from "../../../toasts.js";
import { shortName } from "../../extensionText.js";
import { toResult } from "../../openTarget.js";
import { fileNameOf, webAddress } from "../address.js";
import { boolean, bytes, fields, filled, isNil, listOf, oneOf, string, whole } from "../arguments.js";
import { refuse } from "../refusal.js";
import { createToaster } from "../toaster.js";

/** How long until the next link opens by itself, so a click can't open a pile of them. */
const NEXT_LINK_MS = 1000;
/** As much of a message as a toast could show. */
const MAX_TOAST = 500;
const DEFAULT_OPEN_FILE_BYTES = 5 * 1024 * 1024;
const MAX_OPEN_FILE_BYTES = 20 * 1024 * 1024;
const MAX_ACCEPT_PATTERNS = 32;
const MAX_CONFIRM_TITLE = 120;
const MAX_CONFIRM_MESSAGE = 1000;
const MAX_CONFIRM_BUTTON = 40;
const MAX_PRETTIFY_CHARS = 2 * 1024 * 1024;
const MAX_BADGE_COUNT = 2147483647;
const PRETTIFY_KINDS = ["http-request", "http-response", "json", "html", "js", "css", "xml", "lua"];
const BADGE_TONES = ["neutral", "warning", "error"];
const ACCEPT_PATTERN = /^(?:\*\.)?\.?[a-zA-Z0-9][a-zA-Z0-9._+-]{0,31}$/;

// By mount: its toaster, when it last opened a link, and in-flight prettify abort controllers.
const states = new WeakMap();
function stateOf(mount) {
  if (!states.has(mount)) {
    states.set(mount, {
      toaster: createToaster(mount.app.page.toastStore),
      linkAt: -Infinity,
      confirming: false,
      prettifies: new Set(),
    });
  }
  return states.get(mount);
}

const modalOpen = (mount) => get(mount.app.page.modalStore).length > 0;
let saving = false;
let opening = false;

async function used(mount, what) {
  if (!(await mount.wasUsed()) || !mount.isShown()) throw refuse("needs_click", `${what} works only straight after a click or key press`);
}

const kindOf = oneOf(...TOAST_KINDS);
const prettifyKindOf = oneOf(...PRETTIFY_KINDS);
const badgeToneOf = oneOf(...BADGE_TONES);
const acceptPattern = (value, what) => {
  const text = string(value, what).trim();
  if (!ACCEPT_PATTERN.test(text)) throw refuse("invalid_argument", `${what} must be a file extension such as ".json"`);
  return text;
};
const acceptList = (value, what) => {
  const list = listOf(acceptPattern)(value, what);
  if (list.length > MAX_ACCEPT_PATTERNS) throw refuse("invalid_argument", `${what} takes at most ${MAX_ACCEPT_PATTERNS} patterns`);
  return list;
};

function toast(mount, message, kind) {
  const text = filled(string(message, "message").trim(), "message");
  // Named, so it doesn't pass for the app's own.
  showToast(stateOf(mount).toaster, isNil(kind) ? "neutral" : kindOf(kind, "kind"), `${shortName(mount.extension().name)}: ${text.slice(0, MAX_TOAST)}`);
}

async function open(mount, target) {
  const { open: to } = toResult({ open: target });
  if (!to || to.type === "interface") throw refuse("invalid_argument", "The target must be a pair, finding, test_case or launchpad with its id, or a query");
  const { toaster } = stateOf(mount);
  // Not from a hidden page, nor from under a dialog.
  const still = () => mount.isShown() && !modalOpen(mount);
  if (!still() || !(await mount.app.page.followerFor(toaster)(to, still))) throw refuse("not_shown", "ui.open works only while the interface is on screen");
}

function setBadge(mount, badge) {
  if (isNil(badge)) {
    mount.app.badges?.set(mount.id, null);
    return;
  }
  const given = fields(
    badge,
    { count: whole(0, MAX_BADGE_COUNT), dot: boolean, tone: badgeToneOf },
    { what: "badge" },
  );
  mount.app.badges?.set(mount.id, given);
}

async function copy(mount, text) {
  string(text, "text");
  await used(mount, "ui.copy");
  await mount.app.page.copyText(text);
}

async function saveFile(mount, name, data) {
  const file = fileNameOf(string(name, "name"));
  const content = encodeBase64Bytes(bytes(data, "data"));
  await used(mount, "ui.save_file");
  if (saving) throw refuse("busy", "Another file is being saved");
  saving = true;
  try {
    // Only whether: the path is none of the interface's business.
    return Boolean(await mount.app.page.saveFile("Save File", file, "", "", content));
  } finally {
    saving = false;
  }
}

async function openFile(mount, options) {
  const given = fields(options, { accept: acceptList, max_bytes: whole(1, MAX_OPEN_FILE_BYTES) });
  const limit = given.max_bytes ?? DEFAULT_OPEN_FILE_BYTES;
  await used(mount, "ui.open_file");
  if (opening) throw refuse("busy", "Another file is being opened");
  opening = true;
  try {
    const picked = await mount.app.page.openFile("Open File", given.accept ?? [], limit);
    if (!picked) return null;
    const raw = picked.content_base64 ?? picked.ContentBase64 ?? "";
    const data = decodeBase64Bytes(raw) ?? new Uint8Array();
    if (data.byteLength > limit) throw refuse("file_too_large", `File exceeds the ${limit} byte limit`);
    return { name: fileNameOf(String(picked.name ?? picked.Name ?? "file")), data };
  } catch (err) {
    if (err?.code) throw err;
    const msg = String(err?.message ?? err ?? "");
    if (msg.includes("file_too_large")) throw refuse("file_too_large", msg.replace(/^.*file_too_large:\s*/, ""));
    throw err;
  } finally {
    opening = false;
  }
}

async function confirm(mount, options) {
  const given = fields(
    options,
    {
      title: filled,
      message: filled,
      confirm_label: filled,
      cancel_label: filled,
      destructive: boolean,
    },
    { what: "options", required: ["title", "message"] },
  );
  const title = filled(given.title.trim(), "title").slice(0, MAX_CONFIRM_TITLE);
  const message = filled(given.message.trim(), "message").slice(0, MAX_CONFIRM_MESSAGE);
  const confirmLabel = given.confirm_label?.trim().slice(0, MAX_CONFIRM_BUTTON) || "Confirm";
  const cancelLabel = given.cancel_label?.trim().slice(0, MAX_CONFIRM_BUTTON) || "Cancel";
  await used(mount, "ui.confirm");
  if (modalOpen(mount)) throw refuse("busy", "A dialog is open");
  await modalClosed();
  if (modalOpen(mount)) throw refuse("busy", "A dialog is open");
  const state = stateOf(mount);
  state.confirming = true;
  try {
    return await askModal(mount.app.page.modalStore, {
      // Prefixed with the rig's name so an interface cannot spoof an app prompt.
      title: `${shortName(mount.extension().name)}: ${title}`,
      body: message,
      buttonTextConfirm: confirmLabel,
      buttonTextCancel: cancelLabel,
      modalClasses: given.destructive ? "border-l-4 border-l-error-500" : "",
      meta: { rigConfirm: mount.id, destructive: Boolean(given.destructive) },
    });
  } finally {
    state.confirming = false;
  }
}

async function prettifyText(mount, text, options) {
  const input = string(text, "text");
  const given = fields(options, { kind: prettifyKindOf });
  if (input.length > MAX_PRETTIFY_CHARS) throw refuse("too_large", `text exceeds the ${MAX_PRETTIFY_CHARS} character limit`);
  const format = !given.kind || given.kind === "http-request" || given.kind === "http-response" ? undefined : given.kind;
  const controller = new AbortController();
  const { prettifies } = stateOf(mount);
  prettifies.add(controller);
  try {
    const out = await mount.app.page.prettify(input, format ? { from: 0, format, signal: controller.signal } : { signal: controller.signal });
    return { text: out, changed: out !== input };
  } finally {
    prettifies.delete(controller);
  }
}

async function followLink(mount, href) {
  const address = webAddress(href);
  if (!address) throw refuse("invalid_argument", "Only a whole http or https address opens");
  await used(mount, "A link");
  if (modalOpen(mount)) throw refuse("busy", "A dialog is open");
  const state = stateOf(mount);
  if (Date.now() - state.linkAt < NEXT_LINK_MS) throw refuse("busy", "A link was just opened");
  state.linkAt = Date.now();
  await mount.app.page.openLink(address).catch((err) => toastError(state.toaster, "Link not opened", err));
}

export const page = {
  operations: {
    "ui.toast": { permission: null, run: toast },
    "ui.open": { permission: "ui:navigate", run: open },
    "ui.copy": { permission: null, run: copy },
    "ui.save_file": { permission: null, run: saveFile },
    "ui.open_file": { permission: null, run: openFile },
    "ui.confirm": { permission: null, run: confirm },
    "ui.prettify": { permission: null, run: prettifyText },
    "ui.set_badge": { permission: null, run: setBadge },
    // What the SDK sends for a clicked link; it offers no method for it.
    "ui.link": { permission: null, run: followLink },
  },
  sources: {
    ui: {
      permission: null,
      listen(mount, name, send) {
        if (name !== "focus") throw refuse("unknown_event", `ui has no event ${name}, only: focus`);
        return mount.app.focus?.subscribe(mount.id, send) ?? (() => {});
      },
    },
  },
  start: (mount) => () => {
    const state = states.get(mount);
    if (!state) return;
    state.toaster.stop();
    for (const controller of state.prettifies) controller.abort(refuse("closed", "The interface was stopped"));
    state.prettifies.clear();
    if (state.confirming && get(mount.app.page.modalStore)[0]?.meta?.rigConfirm === mount.id) {
      mount.app.page.modalStore.close?.();
    }
  },
};
