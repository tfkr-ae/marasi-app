// Where a formatter changed the whitespace of a text, found without its help.

const isSpace = (c) => c === 32 || (c >= 9 && c <= 13);

/**
 * The places in `text`, in order, whose whitespace differs in `pretty`, as
 * `{ from, to, now }` with the whitespace that is there now, or null when
 * anything but whitespace differs. `from` and `to` are equal where whitespace
 * was added between two characters.
 */
export function changedGaps(text, pretty) {
	const gaps = [];
	for (let i = 0, j = 0; ; i++, j++) {
		const from = i;
		const start = j;
		while (i < text.length && isSpace(text.charCodeAt(i))) i++;
		while (j < pretty.length && isSpace(pretty.charCodeAt(j))) j++;
		const now = pretty.slice(start, j);
		if (text.slice(from, i) !== now) gaps.push({ from, to: i, now });
		if (i >= text.length || j >= pretty.length) return i >= text.length && j >= pretty.length ? gaps : null;
		if (text[i] !== pretty[j]) return null;
	}
}

/**
 * The first of `ranges` (`[from, to]`, in order and apart, each starting with
 * a character that isn't whitespace) that one of `gaps` changed, in `text`, or
 * null. `text` may be cut inside a range: up to the cut it must be unchanged.
 */
export function changedRange(text, gaps, ranges) {
	let r = 0;
	for (const { from, to, now } of gaps) {
		while (r < ranges.length && ranges[r][1] <= from) r++;
		if (r === ranges.length) return null;
		const [start, stop] = ranges[r];
		if (from <= start) continue;
		// The whitespace can go on past the range, as after a comment that ends with some.
		if (to < stop && to < text.length) return ranges[r];
		if (!now.startsWith(text.slice(from, Math.min(to, stop)))) return ranges[r];
	}
	return null;
}
