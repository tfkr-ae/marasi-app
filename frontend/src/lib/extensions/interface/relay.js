// Runs in the outer frame, which is the app's own. It holds the interface's
// frame, and passes the app's port on to it once. Any later load means the
// interface went somewhere else, so it takes the frame away and tells the app,
// which closes the port. frontend/interfaceScripts.js bundles it.
const app = window.parent;
const { key } = document.currentScript.dataset;
let loads = 0;
let left = false;
// The port for the keys pressed in the interface.
let presses = null;

const inner = () => document.querySelector("iframe");

function leave() {
  if (left) return;
  left = true;
  app.postMessage({ marasi: "left" }, "*");
  inner()?.remove();
}

// Once the interface has loaded and its port is here, whichever comes last.
function tellLoaded() {
  if (loads === 1 && presses) app.postMessage({ marasi: "loaded" }, "*", [presses]);
}

// Set before the frame is parsed, so its first load is seen.
document.addEventListener(
  "load",
  ({ target }) => {
    if (left || target !== inner()) return;
    loads += 1;
    if (loads === 1) tellLoaded();
    else leave();
  },
  true,
);

// The app gives the focus back to this frame, such as when the menu closes. It
// belongs to the interface, which knows what had it (sdk/focus.js). Not before
// this frame has it for good.
window.addEventListener("focus", () =>
  setTimeout(() => {
    const frame = inner();
    if (!frame || !document.hasFocus()) return;
    frame.focus();
    frame.contentWindow.postMessage({ marasi: "focus" }, "*");
  }),
);

window.addEventListener("message", ({ source, data, ports }) => {
  if (left) return;
  const frame = inner()?.contentWindow;
  if (source === app && data?.marasi === "port" && loads === 1) frame.postMessage({ marasi: "port" }, "*", [...ports]);
  // The SDK opens that port before any of the extension's code runs, so the
  // first is the SDK's, and any other the extension's.
  if (source === frame && data?.marasi === "presses" && !presses) {
    presses = ports[0];
    tellLoaded();
  }
  // Whether the researcher clicked or pressed a key in the interface just now.
  // A browser marks this frame for that, as one around the clicked one, and for
  // nothing done elsewhere in the app. No script can: a made-up click marks
  // nothing, and this frame's own word reaches the app as this frame's.
  if (source === app && data?.marasi === "used?") app.postMessage({ marasi: "used", id: data.id, used: navigator.userActivation?.isActive === true }, "*");
  // The SDK says when its page goes, which no load tells when that page hadn't
  // loaded yet. By then the message has no source, so it carries the key that
  // only this interface has.
  if (data?.marasi === "left" && data.key === key) leave();
});
