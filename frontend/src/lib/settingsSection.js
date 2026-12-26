// Which Settings section a ?section=<id> link opens (settings/+page.svelte).

/**
 * @param {string | null} requested the ?section= value
 * @param {string[]} ids the sections Settings lists
 * @returns {string | null} the listed section id, or null
 */
export function settingsSection(requested, ids) {
  return requested && ids.includes(requested) ? requested : null;
}
