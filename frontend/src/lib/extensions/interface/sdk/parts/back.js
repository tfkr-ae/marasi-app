// Mobile step-back (`marasi.ui.on_back`) on the interface side.
// Handlers run newest-first; the first to return `true` keeps the user on the
// interface page. Returning anything else (or throwing) lets the app step back.

export function back(link, win) {
  const handlers = [];

  link.onPush("back", "press", async ({ id }) => {
    let handled = false;
    for (const entry of [...handlers].reverse()) {
      try {
        if ((await Promise.resolve(entry.fn())) === true) {
          handled = true;
          break;
        }
      } catch (err) {
        win.console.error(err);
      }
    }
    link.request("ui.back_reply", id, handled).catch(() => {});
  });

  return {
    ui: {
      /**
       * Intercepts mobile Back (Android Back) while this interface is visible.
       * Return `true` (or a Promise resolving to `true`) to stay on the page.
       */
      on_back(handler) {
        if (typeof handler !== "function") throw new TypeError("The handler must be a function");
        const entry = { fn: handler };
        handlers.push(entry);
        if (handlers.length === 1) link.request("ui.back_listen", true).catch(() => {});
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          const index = handlers.indexOf(entry);
          if (index !== -1) handlers.splice(index, 1);
          if (handlers.length === 0) link.request("ui.back_listen", false).catch(() => {});
        };
      },
    },
  };
}
