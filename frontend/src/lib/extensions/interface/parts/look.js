// The app's look, sent as the interface gets ready and at each change. What
// the first paint needs is in the interface's document (documents.js).
export const look = {
  start: (mount) => mount.app.theme.subscribe((theme) => mount.push("theme", "theme", theme)),
};
