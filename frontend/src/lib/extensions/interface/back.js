// Coordinates Android Back between the app and any visible rig interface that
// registered a `marasi.ui.on_back` handler (parts/back.js).

/** Maximum time to wait for a rig's on_back handler before falling back to leaving the page. */
export const BACK_TIMEOUT_MS = 500;

const handlers = new Set();

/**
 * Registers an interface's back-step interceptor while its bridge is open.
 * `entry` is `{ isShown(): boolean, hasHandler(): boolean, ask(leave: () => void): boolean }`.
 */
export function registerInterfaceBack(entry) {
  handlers.add(entry);
  return () => {
    handlers.delete(entry);
  };
}

/**
 * Asks the currently visible rig interface with an active `on_back` handler to
 * handle Android Back. Returns true synchronously when an interface has taken
 * responsibility (and will call `leave()` if it declines or times out), or
 * false when no visible interface wants Back.
 */
export function askInterfaceBack(leave) {
  for (const entry of handlers) {
    if (entry.isShown() && entry.hasHandler()) {
      return entry.ask(leave);
    }
  }
  return false;
}
