// Which parts of the Response bar fit on its one line (ResponseBar.svelte).

/** The bar's optional parts, the first to give way first. The status always shows. */
export const BAR_DROP_ORDER = ["browser", "chef", "time", "mode", "length", "toggles"];

// Parts that sit in the right-hand group, each a gap apart. The others
// follow the status as text.
const SPACED = new Set(["browser", "chef", "mode", "toggles"]);

/**
 * The parts that move into the ⋯ popover. `widths` maps each part the bar
 * has to its natural width, `base` is what always shows, `gap` the space
 * between items and `menu` the ⋯ button's width, all in px.
 */
export function hiddenBarParts({ available, base, gap, menu, widths }) {
	const parts = BAR_DROP_ORDER.filter((part) => part in widths);
	const hidden = [];
	const width = () =>
		parts
			.filter((part) => !hidden.includes(part))
			.reduce((sum, part) => sum + widths[part] + (SPACED.has(part) ? gap : 0), base) +
		(hidden.length ? menu + gap : 0);
	for (const part of parts) {
		if (width() <= available) break;
		hidden.push(part);
	}
	return hidden;
}
