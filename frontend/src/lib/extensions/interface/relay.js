// Runs in the app's own page in an interface's view, around the interface's
// frame (documents.js), and is all that frame can talk to. It opens the
// interface, passes what it sends on to the app (wire.js) and the app's answers
// back, and says when its page went somewhere else.
// frontend/interfaceScripts.js bundles it.
import { SANDBOX } from "./sandbox.js";
import { createWire } from "./wire.js";

const { key } = document.currentScript.dataset;
document.currentScript.remove();

// The way out and in. The app's native side runs no script in here: a browser
// takes that for a click of the researcher's (`used`, below).
// - macOS, iOS and Linux: `marasi` takes a text, and `marasiNext` answers with
//   the next ones, as JSON, once there are some. The interface's frame has
//   both too, so `marasiNext` answers only who has the key.
// - Windows and Android have a port.
// - The server build has the view as a frame of the app's page.
const webkit = window.webkit?.messageHandlers;
const port = window.chrome?.webview ?? window.marasiView;
const out = webkit?.marasi ?? port;
const wire = createWire(key, {
  send: (text) => (out ? out.postMessage(text) : window.parent.postMessage(text, "*")),
  receive,
});
async function listen() {
  for (;;) for (const text of JSON.parse(await webkit.marasiNext.postMessage(key))) wire.hear(text);
}
if (webkit?.marasiNext) listen();
else if (window.chrome?.webview) port.addEventListener("message", ({ data }) => wire.hear(data));
else if (port) port.onmessage = ({ data }) => wire.hear(data);
else window.addEventListener("message", ({ source, data }) => source === window.parent && wire.hear(data));

let frame = null;
// Whether the view is over the app's page. Behind it, a screen reader would
// still find what is in it.
let shown = false;
const tellReaders = () => (shown ? frame?.removeAttribute("aria-hidden") : frame?.setAttribute("aria-hidden", "true"));
let loads = 0;
let left = false;
// The port for the keys pressed in the interface, and the link's.
let presses = null;
let link = null;
// The key that this opening's own SDK has.
let opening = "";

function open({ html, id }) {
  opening = id;
  frame = document.createElement("iframe");
  frame.setAttribute("sandbox", SANDBOX);
  frame.referrerPolicy = "no-referrer";
  frame.addEventListener("load", () => {
    loads += 1;
    if (loads > 1) leave();
    else tellLoaded();
  });
  frame.srcdoc = html;
  tellReaders();
  document.getElementById("after").before(frame);
}

function leave() {
  if (left) return;
  left = true;
  wire.say({ left: true });
  frame.remove();
}

// Once the interface has loaded and its port is here, whichever comes last.
function tellLoaded() {
  if (loads !== 1 || !presses || link) return;
  const { port1, port2 } = new MessageChannel();
  link = port1;
  wire.say({ loaded: true });
  link.onmessage = ({ data }) => wire.say({ link: data });
  presses.onmessage = ({ data }) => {
    tellFocus();
    wire.say({ press: data });
  };
  frame.contentWindow.postMessage({ marasi: "port" }, "*", [port2]);
}

// The focus belongs to the interface, which knows what had it (sdk/focus.js).
function giveFocus() {
  if (!frame) return;
  frame.focus();
  frame.contentWindow?.postMessage({ marasi: "focus" }, "*");
}

function receive(message) {
  if (message.open) open(message.open);
  if (message.link && !left) link?.postMessage(message.link);
  if (message.focus) giveFocus();
  if (typeof message.shown === "boolean") {
    shown = message.shown;
    tellReaders();
  }
  if (message.background) document.documentElement.style.background = message.background;
  // Whether the researcher clicked or pressed a key in the interface just now.
  // A browser marks this page for that, as one around the clicked one. No
  // script can: a made-up click marks nothing.
  if (message.used) wire.say({ used: message.used, yes: navigator.userActivation?.isActive === true });
  // Its page goes, and the SDK sends what must not be lost.
  if (message.close) {
    left = true;
    frame?.remove();
  }
}

window.addEventListener("message", ({ source, data, ports }) => {
  if (left || !frame) return;
  // The SDK opens that port before any of the extension's code runs, so the
  // first is the SDK's, and any other the extension's.
  if (source === frame.contentWindow && data?.marasi === "presses" && !presses) {
    presses = ports[0];
    tellLoaded();
  }
  // The SDK says when its page goes, which no load tells when that page hadn't
  // loaded yet. By then the message has no source, so it carries the key that
  // only this interface has.
  if (data?.marasi === "left" && data.key === opening) leave();
});

// Whether the view has the keyboard. A click straight into the interface's
// frame gives this page no event, so it looks for itself.
let focused = false;
function tellFocus() {
  const now = document.hasFocus();
  if (focused === now) return;
  focused = now;
  wire.say({ focused });
}
setInterval(tellFocus, 100);
window.addEventListener("focus", () =>
  setTimeout(() => {
    tellFocus();
    if (focused && document.activeElement === document.body) giveFocus();
  }),
);

// Tab past either end goes on in the app's page. Tab into this one lands here
// too, and goes on to the interface.
for (const id of ["before", "after"]) document.getElementById(id).addEventListener("focus", () => (focused ? wire.say({ tab: id }) : giveFocus()));

wire.say({ up: true });
