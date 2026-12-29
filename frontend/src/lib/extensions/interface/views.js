// Where an interface runs: a web view of its own over the app's page, so that
// one that hangs can't take the app with it, and none can talk to another.
// Android's are asked for from the app's activity, the others from Go
// (interface_view.go). A server build, whose page is in the researcher's own
// browser, has none: there it is a frame of the page.
//
// `open({id, element, page, hear, fail})` opens one with the HTML `page`, whose
// texts go to `hear`. `fail(why)` says that it can't be opened. It gives
// - `say(text)`: gives it a text,
// - `place({x, y, width, height, shown, holes, page})`: where it lies, in the
//   app's page's px, `page` px wide,
// - `focus()`, and `blur()`, which gives the focus back to the app's page,
// - `picture()`: resolves to how it looks, as an address, or "",
// - `close()`.
import { androidNative } from "../../androidNative.js";
import {
  CloseInterfaceView,
  CloseInterfaceViews,
  FocusInterfaceView,
  InterfaceViews,
  OpenInterfaceView,
  PictureOfInterfaceView,
  PlaceInterfaceView,
  TellInterfaceView,
} from "../../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { on } from "../../runtime.js";
import { SANDBOX } from "./sandbox.js";

const failed = (err) => console.error("An interface's view:", err);

/** Go's. */
function goViews() {
  const hear = new Map();
  on("interface-view", ({ id, text }) => hear.get(id)?.(text));
  // Those of the window's page before this one.
  const ready = CloseInterfaceViews().catch(failed);
  return {
    open({ id, page, hear: heard, fail }) {
      hear.set(id, heard);
      const opened = ready.then(() => OpenInterfaceView(id, page));
      opened.catch((err) => fail(err.message));
      // One at a time: where it lies must end as it was said last.
      let last = opened;
      const inTurn = (call) => (last = last.then(call, call).catch(failed));
      return {
        say: (text) => opened.then(() => TellInterfaceView(id, text)).catch(failed),
        place: (place) => inTurn(() => PlaceInterfaceView(id, place)),
        focus: () => inTurn(() => FocusInterfaceView(id, true)),
        blur: () => inTurn(() => FocusInterfaceView(id, false)),
        picture: () => opened.then(() => PictureOfInterfaceView(id)),
        close() {
          hear.delete(id);
          inTurn(() => CloseInterfaceView(id));
        },
      };
    },
  };
}

/** The frames of a server build's page. */
export const frameViews = {
  open({ element, page, hear }) {
    const frame = Object.assign(document.createElement("iframe"), { srcdoc: page, referrerPolicy: "no-referrer", title: element.title });
    frame.setAttribute("sandbox", SANDBOX);
    frame.style.cssText = "display:block;width:100%;height:100%;border:0";
    // Its first text can come before the browser has swapped the page in, and
    // an answer would then go to the blank one before it. The key in each text
    // says whose it is (wire.js), as the source would.
    const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
    const listen = ({ data }) => hear(data);
    window.addEventListener("message", listen);
    element.append(frame);
    return {
      say: (text) => loaded.then(() => frame.contentWindow?.postMessage(text, "*")),
      place() {},
      focus: () => frame.focus(),
      blur: () => window.focus(),
      picture: async () => "",
      close() {
        window.removeEventListener("message", listen);
        frame.remove();
      },
    };
  },
};

let found = null;
/** Resolves to the views of this device. Throws with why there are none. */
export function interfaceViews() {
  found ??= (async () => {
    if (androidNative) return androidNative.views();
    const kind = await InterfaceViews();
    if (kind === "frame") return frameViews;
    if (kind !== "") throw new Error(kind);
    return goViews();
  })();
  found.catch(() => (found = null));
  return found;
}
