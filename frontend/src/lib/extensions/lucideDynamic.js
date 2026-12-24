// Lazily loads the full lucide-svelte icon map only when an extension
// actually renders a dynamic icon by name, keeping all 1,500+ icons out of
// the startup vendor bundle.
let cached = null;
let loading = null;

export function getCachedLucideIcon(name) {
  return name && cached ? (cached[name] ?? null) : null;
}

export function loadLucideIcons() {
  if (cached) return Promise.resolve(cached);
  if (!loading) {
    loading = import("lucide-svelte").then(
      (mod) => {
        cached = mod;
        return mod;
      },
      (err) => {
        loading = null;
        throw err;
      },
    );
  }
  return loading;
}
