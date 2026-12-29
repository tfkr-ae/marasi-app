// Sends what goes wrong in an interface to the extension's log: uncaught
// errors, unhandled rejections, console.error and console.warn.

function inWords(value) {
  if (value instanceof Error) {
    const what = `${value.name}: ${value.message}`;
    // WebKit's stack leaves out what went wrong.
    return !value.stack || value.stack.includes(value.message) ? value.stack || what : `${what}\n${value.stack}`;
  }
  if (typeof value !== "object" || value === null) return String(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function reportErrors(link, win) {
  const log = (level, values) => link.request("log", values.map(inWords).join(" "), level).catch(() => {});
  win.addEventListener("error", ({ error, message, lineno }) => {
    // One without either is a picture or a style that didn't load.
    if (error ?? message) log("error", [error ?? `${message} (line ${lineno})`]);
  });
  win.addEventListener("unhandledrejection", ({ reason }) => log("error", ["Unhandled rejection:", reason]));
  for (const level of ["error", "warn"]) {
    const print = win.console[level];
    win.console[level] = (...values) => {
      print.apply(win.console, values);
      log(level, values);
    };
  }
}
