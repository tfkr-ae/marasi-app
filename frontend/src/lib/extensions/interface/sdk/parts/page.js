// What an interface can do outside its own page, and its links. The app
// decides about each (../../parts/page.js): nothing here is a check.

// The link in `event`'s path, which may be in a shadow tree or an SVG.
function addressIn(event) {
  const link = event.composedPath().find((node) => (node.localName === "a" || node.localName === "area") && (node.hasAttribute("href") || node.hasAttribute("xlink:href")));
  return link ? (link.getAttribute("href") ?? link.getAttribute("xlink:href")) : null;
}

/** Hands clicked links to the app. The frame itself can't go anywhere: that would stop the interface. */
function takeLinks(link, win) {
  function follow(event) {
    // The page's own code can handle a link, such as a router's.
    if (event.defaultPrevented) return;
    const address = addressIn(event);
    if (address === null) return;
    event.preventDefault();
    // One within the page has no address of its own here: it would load the app's.
    if (address.startsWith("#")) win.document.getElementById(decodeURIComponent(address.slice(1)))?.scrollIntoView();
    else link.request("ui.link", address).catch((err) => win.console.warn(`Link not opened: ${err.message}`));
  }
  // On the window, so the page's own handlers go first.
  win.addEventListener("click", follow);
  win.addEventListener("auxclick", (event) => event.button === 1 && follow(event));
}

export const page = (link, win) => {
  takeLinks(link, win);
  return {
    ui: {
      /** Shows a toast. `kind` is "neutral" (the default), "success", "warning" or "error". */
      toast: (message, kind) => link.request("ui.toast", message, kind),
      /** Goes to `{type, id}` of a pair, finding, test_case, launchpad or messages, `{type: "query", query}`, or `{type: "rig_settings"}`. Needs ui:navigate. */
      open: (target) => link.request("ui.open", target),
      /** Copies a text, straight after a click or key press. */
      copy: (text) => link.request("ui.copy", text),
      /** Asks where to save a text or bytes, straight after a click or key press. Resolves to false when cancelled. */
      save_file: (name, data) => link.request("ui.save_file", name, data),
      /** Asks to pick a local file, straight after a click or key press. Resolves to `{name, data}` or null when cancelled. */
      open_file: (options) => link.request("ui.open_file", options),
      /** Shows a native confirmation modal prefixed with the rig's name, straight after a click or key press. */
      confirm: (options) => link.request("ui.confirm", options),
      /** Opens Marasi App's native traffic pair picker, straight after a click or key press. Needs traffic:read. */
      pick_pairs: (options) => link.request("ui.pick_pairs", options),
      /** Sends bytes or text into a new CyberChef recipe and opens CyberChef, straight after a click or key press. Needs ui:navigate. */
      send_to_cyberchef: (data, options) => link.request("ui.send_to_cyberchef", data, options),
      /** Prettifies an HTTP message or code body off-thread using Marasi App's formatters. */
      prettify: (text, options) => link.request("ui.prettify", text, options),
      /** Registers page-scoped ⌘K commands for this rig's interface (max 32). Empty array clears them. */
      set_commands: (commands) => link.request("ui.set_commands", commands),
      /** Runs `callback` when the researcher chooses one of this interface's page-scoped ⌘K commands. */
      on_command: (callback) => link.listen("ui", "command", callback),
      /** Runs `callback` when an action or notification opens this interface with a `focus` value. */
      on_focus: (callback) => link.listen("ui", "focus", callback),
      /** Sets or clears this rig's rail tile badge (`null` or `{}` clears). */
      set_badge: (badge) => link.request("ui.set_badge", badge ?? null),
    },
  };
};
