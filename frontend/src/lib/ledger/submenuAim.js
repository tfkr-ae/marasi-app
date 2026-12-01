// Whether the pointer is on its way into an open submenu, so the row menu
// can keep that submenu open while the pointer crosses the rows between.
// Plain module: no Svelte or DOM, so tests load it directly.

/** How long an open submenu stays after the pointer leaves its row, in ms. */
export const CLOSE_DELAY = 200;
/** How long it stays while the pointer still heads into it, in ms. */
export const AIM_DELAY = 450;
/** How far above and below the submenu still counts as heading into it, in px. */
const SLACK = 32;
/** How far behind the pointer the triangle's apex sits, in px, so a small
 * wobble along the row still counts. */
const APEX_BACK = 6;

/**
 * Whether the move from `from` to `to` ({ x, y }, viewport px) heads into
 * `panel` (a viewport rect { left, top, right, bottom }), which opens to
 * the left of its parent when `leftward`. The pointer heads into it while
 * `to` lies in the triangle between `from` (a little behind it) and the
 * panel's near edge, stretched by SLACK above and below.
 */
export function headsInto(from, to, panel, leftward = false) {
  if (!from || !to || !panel) return false;
  const edge = leftward ? panel.right : panel.left;
  const away = leftward ? 1 : -1;
  // Already past the near edge, beside the panel: it reaches it next.
  if ((leftward ? to.x <= edge : to.x >= edge) && to.y >= panel.top - SLACK && to.y <= panel.bottom + SLACK) return true;
  // Moving away from the panel never heads into it.
  if (leftward ? to.x > from.x : to.x < from.x) return false;
  const apex = { x: from.x + away * APEX_BACK, y: from.y };
  const top = { x: edge, y: panel.top - SLACK };
  const bottom = { x: edge, y: panel.bottom + SLACK };
  return inTriangle(to, apex, top, bottom);
}

function cross(a, b, p) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

function inTriangle(p, a, b, c) {
  const d1 = cross(a, b, p);
  const d2 = cross(b, c, p);
  const d3 = cross(c, a, p);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}
