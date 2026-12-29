// Live indicator state for the Workshop rail tile and mobile More sheet entry.
// Active only while a Bench hook is currently attached on the open project.

/**
 * Returns `{ active, dot, title }` for the Workshop rail icon from the open
 * project's Bench hook status (`GET /workshop/hook` / `workshop.hook.*`).
 */
export function workshopIndicator(hook) {
  if (hook?.status !== "attached") {
    return { active: false, dot: "", title: "Workshop" };
  }
  const name = typeof hook.snippetName === "string" ? hook.snippetName.trim() : "";
  return {
    active: true,
    dot: "bg-success-500",
    title: name ? `Workshop · Bench hook active: ${name}` : "Workshop · Bench hook active",
  };
}
