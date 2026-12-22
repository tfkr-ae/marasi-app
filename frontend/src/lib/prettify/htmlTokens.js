// Reads HTML into tokens, with as much of the standard's tree building as it
// takes to know which element each is in and where whitespace would change
// the tree. Where that is too much to follow, the whitespace is fixed.

export const TEXT = 0;
export const COMMENT = 1; // or a doctype or an instruction
export const OPEN = 2; // a start tag
export const CLOSE = 3; // an end tag that ends an element
export const EMPTY = 4; // a start tag with no content or end tag, a whole element that stays as it is, or a tag cut short
export const RAW = 5; // a whole `<script>` or `<style>`
export const IGNORED = 6; // a tag that does nothing
export const END = 7; // `</body>` or `</html>`, which what follows can undo

const flagged = (flag, names) => names.split(" ").map((name) => [name, flag]);
export const BLOCK = 1; // starts and ends a line, as browsers show it
export const HIDDEN = 2; // shows nothing
export const ATOM = 4; // sits in a line but has lines of its own
const VOID = 8; // has no content or end tag
const FORMATTING = 16; // starts again in the next block when it isn't ended
const SPECIAL = 32; // stops the search for an inline element to end
const ENDS_P = 64;
const SCOPE = 128; // hides the elements around it from the tags inside it
const VERBATIM = 256; // its whitespace is shown
const OPAQUE = 512; // its content isn't tags
const IN_HEAD = 1024;
const TABLE_PART = 2048;
const MARKER = 4096; // unended formatting elements stay outside it, or inside
const NOT_REOPENING = 8192; // doesn't start unended formatting elements again

const FLAGS = new Map();
for (const [name, flag] of [
  ...flagged(BLOCK, "html head body address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 header hgroup hr legend li listing main menu nav ol optgroup option p plaintext pre search section summary ul xmp table caption colgroup col thead tbody tfoot tr td th"),
  ...flagged(HIDDEN, "script style title link meta base noframes template"),
  ...flagged(ATOM, "select button object video audio marquee applet datalist canvas"),
  ...flagged(VOID, "area base basefont bgsound br col embed frame hr img image input keygen link meta param source track wbr"),
  ...flagged(FORMATTING, "a b big code em font i nobr s small strike strong tt u"),
  ...flagged(SPECIAL, "address applet area article aside base basefont bgsound blockquote body br button caption center col colgroup dd details dir div dl dt embed fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html iframe img input keygen li link listing main marquee menu meta nav noembed noframes noscript object ol p param plaintext pre script search section select source style summary table tbody td template textarea tfoot th thead title tr track ul wbr xmp"),
  ...flagged(ENDS_P, "address article aside blockquote center details dialog dir div dl dd dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p plaintext pre search section summary table ul xmp"),
  ...flagged(SCOPE, "applet caption html table td th marquee object template"),
  ...flagged(VERBATIM, "pre listing"),
  ...flagged(OPAQUE, "script style title textarea iframe noembed noframes noscript xmp"),
  ...flagged(IN_HEAD, "base basefont bgsound link meta noframes noscript script style template title"),
  ...flagged(TABLE_PART, "caption colgroup col thead tbody tfoot tr td th"),
  ...flagged(MARKER, "applet object marquee template caption td th"),
  ...flagged(NOT_REOPENING, "base basefont bgsound link meta noframes script style template title param source track textarea iframe noembed noscript"),
]) {
  FLAGS.set(name, (FLAGS.get(name) ?? 0) | flag);
}
export const flagsOf = (name) => FLAGS.get(name) ?? 0;

const NAMES = (names) => new Set(names.split(" "));
const HEADINGS = NAMES("h1 h2 h3 h4 h5 h6");
const IMPLIED_ENDS = NAMES("dd dt li optgroup option p rb rp rt rtc");
const BLOCK_ENDS = NAMES("address applet article aside blockquote button center details dialog dir div dl fieldset figcaption figure footer header hgroup listing main marquee menu nav object ol pre search section select summary ul dd dt li p");
const TABLE_CONTEXT = NAMES("table thead tbody tfoot tr");
const ROW_GROUPS = NAMES("thead tbody tfoot");
const IN_TABLE = NAMES("script style template form");
const REOPENING = NAMES("option optgroup xmp"); // though they are blocks
const SELECT_CONTENT = NAMES("option optgroup hr script template");

const SHOWS_SPACE = /\sstyle\s*=[^>]*white-space(?:-collapse)?\s*:\s*(?:pre|break|preserve)/i;
const HIDDEN_INPUT = /\stype\s*=\s*["']?hidden["'\s/>]/i;

// Past this many open elements the rest stays as it is: finding what a tag
// ends takes ever longer, and browsers stop nesting long before it.
const MAX_OPEN = 1000;

const isSpace = (c) => c === 32 || c === 10 || c === 9 || c === 13 || c === 12;
const isLetter = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90);
const TAG_NAME = /[^\s/>]*/y;

/** Where the first `mark` from `i` ends; the end of the text when there is none. */
function past(text, mark, i) {
  const at = text.indexOf(mark, i);
  return at < 0 ? text.length : at + mark.length;
}

/** Whether a tag, a comment or the like starts at `i`. */
function startsTag(text, i) {
  if (text.charCodeAt(i) !== 60) return false;
  const next = text.charCodeAt(i + 1);
  return isLetter(next) || next === 33 || next === 63 || (next === 47 && i + 2 < text.length);
}

/** Where the comment at `i` ends. */
export function commentEnd(text, i) {
  if (text.startsWith(">", i + 4)) return i + 5;
  if (text.startsWith("->", i + 4)) return i + 6;
  const end = /--!?>/g;
  end.lastIndex = i + 4;
  return end.test(text) ? end.lastIndex : text.length;
}

/** Where the tag whose name ends at `i` ends, or -1 when the text ends first. A `>` in a quoted value doesn't end it. */
export function tagEnd(text, i, onValue = null) {
  let value = false; // right after a name's `=`
  let name = false; // in or right after an attribute's name
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 62) return i + 1;
    if (isSpace(c)) continue;
    if (value) {
      value = name = false;
      if (c === 34 || c === 39) {
        const from = i + 1;
        i = text.indexOf(text[i], from);
        if (i < 0) return -1;
        onValue?.(from, i);
      } else {
        const from = i;
        while (i < text.length && !isSpace(text.charCodeAt(i)) && text.charCodeAt(i) !== 62) i++;
        onValue?.(from, i);
        i--;
      }
    } else if (c === 61 && name) value = true;
    else name = c !== 47;
  }
  return -1;
}

/** Where the end tag that ends the opaque element `name`, whose content is at `i`, starts; the end of the text when there is none. */
export function contentEnd(text, i, name) {
  const mark = name === "script" ? /<\/script(?=[\s/>])|<!--|-->|<script(?=[\s/>])/gi : new RegExp(`</${name}(?=[\\s/>])`, "gi");
  mark.lastIndex = i;
  let escaped = false; // inside `<!--`
  let nested = false; // inside `<script>` inside that, whose end tag ends only itself
  for (let match; (match = mark.exec(text)); ) {
    if (match[0] === "<!--") {
      if (!escaped) mark.lastIndex -= 2; // `<!-->` ends itself
      escaped = true;
    } else if (match[0] === "-->") escaped = nested = false;
    else if (match[0][1] !== "/") nested = escaped;
    else if (nested) nested = false;
    else return match.index;
  }
  return text.length;
}

const METADATA = /<!--[^]*?-->|<style(?=[\s/>])[^>]*>[^]*?<\/style\s*>|<(?:link|meta)(?=[\s/>])[^>]*>|[\t-\r ]+/gi;
const isMetadata = (code) => !code.replace(METADATA, "");

/** Whether something that starts in `code` doesn't end in it. */
function leaksOut(code) {
  const mark = /<!--|<(script|style|title|textarea|iframe|noembed|noframes|xmp|plaintext)(?=[\s/>])/gi;
  for (let match; (match = mark.exec(code)); ) {
    const end = match[1] ? contentEnd(code, mark.lastIndex, match[1].toLowerCase()) : commentEnd(code, match.index);
    if (end === code.length && !(!match[1] && /--!?>$/.test(code))) return true;
    mark.lastIndex = end;
  }
  return false;
}

// Elements that end an SVG or MathML element they are in.
const NOT_FOREIGN = NAMES("b big blockquote body br center code dd div dl dt em embed font h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var");
const HOLDS_HTML = NAMES("foreignobject desc title annotation-xml mi mo mn ms mtext");

/** Where the SVG or MathML element at `i` ends, or -1 when that isn't clear. */
function foreignEnd(text, i) {
  const open = [];
  let html = 0; // how many elements around hold HTML
  while (i < text.length) {
    i = text.indexOf("<", i);
    if (i < 0) break;
    if (text.startsWith("<!--", i)) {
      i = commentEnd(text, i);
      continue;
    }
    if (text.startsWith("<![CDATA[", i)) {
      if (html) return -1;
      i = past(text, "]]>", i);
      continue;
    }
    const isEnd = text.charCodeAt(i + 1) === 47;
    if (!isLetter(text.charCodeAt(i + (isEnd ? 2 : 1)))) {
      i++;
      continue;
    }
    TAG_NAME.lastIndex = i + (isEnd ? 2 : 1);
    const name = TAG_NAME.exec(text)[0].toLowerCase();
    i = tagEnd(text, TAG_NAME.lastIndex);
    if (i < 0) break;
    if (isEnd) {
      if (open.pop() !== name) return -1;
      if (HOLDS_HTML.has(name)) html--;
      if (!open.length) return i;
      continue;
    }
    if (!html && NOT_FOREIGN.has(name)) return -1;
    if (html && flagsOf(name) & OPAQUE) {
      const end = contentEnd(text, i, name);
      if (end === text.length) break;
      i = past(text, ">", end);
      continue;
    }
    if (html && flagsOf(name) & VOID) continue;
    if (text.charCodeAt(i - 2) === 47 && !(html && NOT_FOREIGN.has(name))) {
      if (!open.length) return i;
      continue;
    }
    open.push(name);
    if (HOLDS_HTML.has(name)) html++;
  }
  return text.length;
}

/** `ranges` with those that overlap made one. */
function merged(ranges) {
  const apart = [];
  for (const [first, last] of ranges.sort((a, b) => a[0] - b[0])) {
    const before = apart.at(-1);
    if (before && first <= before[1]) before[1] = Math.max(before[1], last);
    else apart.push([first, last]);
  }
  return apart;
}

/**
 * The tokens of `text`, without the whitespace between them, as parallel
 * arrays:
 * - `kinds`, `from` and `to`, and `flags`, those of its element.
 * - `owner`: the start tag of the element it is in; for an end tag, its own
 *   element's; -1 when there is none.
 * - `holds`: for a start tag, whether a block-level element is inside, other
 *   than in an ATOM.
 * - `content`: for a RAW token, where its content starts and ends.
 * `tagless` has the tokens ahead of which an inline element starts or ends
 * without a tag. `fixed` says of each token, and of the end, whether the
 * whitespace ahead of it must stay as it is. `rootHolds` is `holds` for what
 * is in no element.
 */
export function readHtml(text) {
  const kinds = [];
  const from = [];
  const to = [];
  const flags = [];
  const owner = [];
  const holds = [];
  const content = new Map();
  const fixed = [];
  const fixedRanges = []; // more of them, found later: first and past the last
  let rootHolds = false;

  // The open elements: names, start tags and flags. One that started again
  // by itself has no start tag, so below zero (`~t`) the token it is ahead of.
  const names = [];
  const starts = [];
  const states = [];
  const counts = new Map(); // how many of each name are open
  // The formatting elements that ended without an end tag, by name, and a
  // null for each open MARKER. The next text or inline element starts those
  // after the last null again.
  const unended = [];
  let keeper = -1; // the start tag of the element whose whitespace is shown
  let hasRoot = false;
  let hasHead = false;
  let hasBody = false;
  let hasForm = false;
  let hasDoctype = false;
  let headLeaks = false; // without scripting, the body starts in a `<noscript>` in the head
  let stopped = false; // the rest stays as it is, as one token
  let isFixed = false; // the whitespace ahead of the token being read
  const tagless = new Set();
  const fixing = []; // start tags of open elements in which all whitespace is

  const isOpen = (name) => (counts.get(name) ?? 0) > 0;
  const topName = () => names[names.length - 1];

  function push(name, start, state) {
    names.push(name);
    starts.push(start);
    states.push(state);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (state & MARKER) unended.push(null);
  }

  /** Takes the element at `at` off the list of open ones, and leaves those inside it. */
  function remove(at) {
    counts.set(names[at], counts.get(names[at]) - 1);
    if (starts[at] === keeper && keeper >= 0) keeper = -1;
    const [state] = states.splice(at, 1);
    names.splice(at, 1);
    starts.splice(at, 1);
    if (state & MARKER) unended.length = unended.lastIndexOf(null);
  }

  /** Notes that the inline element at `at` ends without an end tag, so after the whitespace ahead of the token being read. */
  function noteCut(at) {
    if (!(states[at] & (BLOCK | HIDDEN)) && (starts[at] < 0 || states[at] & ATOM || !holds[starts[at]])) tagless.add(kinds.length);
  }

  /** Ends the elements from `at` on. Only the first has an end tag, if `ended`. */
  function endFrom(at, ended = true) {
    const restart = [];
    while (names.length > at) {
      const last = names.length - 1;
      const name = names[last];
      if (!(ended && last === at)) noteCut(last);
      if (states[last] & MARKER) restart.length = 0;
      else if (states[last] & FORMATTING && !(ended && last === at)) restart.unshift(name);
      remove(last);
    }
    unended.push(...restart);
  }

  /** Where the innermost open element that `matches` is, or -1 when one that `stops` hides it. */
  function find(matches, stops) {
    for (let at = names.length - 1; at >= 0; at--) {
      if (matches(names[at])) return at;
      if (stops(names[at], states[at])) return -1;
    }
    return -1;
  }
  const inScope = (_, state) => state & SCOPE;
  const inTable = (name) => name === "table" || name === "template";
  const findNamed = (name, stops = inScope) => (isOpen(name) ? find((other) => other === name, stops) : -1);

  function endP() {
    const at = findNamed("p", (name, state) => name === "button" || state & SCOPE);
    if (at >= 0) endFrom(at, false);
  }

  /** Starts the unended formatting elements again, ahead of the token being read. */
  function reopen() {
    for (const name of unended.splice(unended.lastIndexOf(null) + 1)) {
      push(name, ~kinds.length, flagsOf(name));
      tagless.add(kinds.length);
    }
  }

  /** Adds a token; the last one, of all that is left, when the rest can't be read. */
  function add(kind, start, end, state = 0, parent = starts.findLast((tag) => tag >= 0) ?? -1) {
    kinds.push(stopped ? EMPTY : kind);
    from.push(start);
    to.push(stopped ? text.length : end);
    flags.push(stopped ? 0 : state);
    owner.push(parent);
    holds.push(false);
    fixed.push(stopped || isFixed);
  }

  /** Marks the open elements as holding a block-level element. */
  function hold() {
    let at = starts.length - 1;
    for (; at >= 0; at--) {
      if (starts[at] < 0) continue;
      if (holds[starts[at]]) return;
      holds[starts[at]] = true;
      if (states[at] & (ATOM | HIDDEN)) return;
    }
    rootHolds = true;
  }

  /** Fixes the whitespace in the open element at `at`, up to where it ends. */
  function fixInside(at) {
    if (starts[at] < 0) stopped = true;
    if (stopped || fixing.includes(starts[at])) return;
    fixing.push(starts[at]);
    fixedRanges.push([starts[at] + 1, kinds.length]);
    isFixed = true;
  }

  /** Content that doesn't belong in a table is moved ahead of it, into the line there if there is one. */
  function misplace() {
    const at = names.lastIndexOf("table");
    if (at < 0) {
      stopped = true;
      return;
    }
    if (starts[at] >= 0) flags[starts[at]] = ATOM;
    fixInside(at);
  }

  /** Ends the formatting element `name`: whether it did, or null when blocks inside it are still open. */
  function endFormatting(name) {
    const at = names.lastIndexOf(name);
    if (at < 0) {
      const last = unended.lastIndexOf(name);
      if (last > unended.lastIndexOf(null)) unended.splice(last, 1);
      return false;
    }
    let block = -1;
    let blocks = 0;
    for (let i = names.length - 1; i > at; i--) {
      if (states[i] & SCOPE) return false;
      if (states[i] & SPECIAL) {
        if (block < 0) block = i;
        blocks++;
      }
    }
    if (block < 0) {
      endFrom(at);
      return true;
    }
    // It ends in each of those blocks and starts again in the next, which
    // puts the whitespace there inside it.
    if (blocks > 6) stopped = true;
    if (starts[at] >= 0) holds[starts[at]] = false;
    fixedRanges.push([starts[at] < 0 ? ~starts[at] : starts[at] + 1, kinds.length + 1]);
    endFrom(block + 1, false);
    for (let i = block - 1; i >= at; i--) if (i === at || !(states[i] & (SPECIAL | FORMATTING))) remove(i);
    return null;
  }

  /** Ends the element at `at`, and returns its start tag. */
  function endAt(at) {
    const start = starts[at];
    endFrom(at);
    return start;
  }

  /** Ends the innermost element `name`, unless one that `stops` hides it. */
  function endNamed(name, stops) {
    const at = findNamed(name, stops);
    return at < 0 ? null : endAt(at);
  }

  /**
   * Does what an end tag does, and returns the start tag of the element it
   * ends: below zero when that has none or only part of it ends, and null when
   * the tag ends nothing.
   */
  function endTag(name) {
    if (flagsOf(name) & FORMATTING) {
      const start = starts[names.lastIndexOf(name)];
      const ended = endFormatting(name);
      return ended === null ? -1 : ended ? start : null;
    }
    if (HEADINGS.has(name)) {
      const at = find((other) => HEADINGS.has(other), inScope);
      return at < 0 ? null : endAt(at);
    }
    if (name === "form" && !isOpen("template")) {
      const at = findNamed("form");
      hasForm = false;
      if (at < 0) return null;
      while (names.length - 1 > at && IMPLIED_ENDS.has(topName())) endFrom(names.length - 1, false);
      if (names.length - 1 === at) return endAt(at);
      // The elements inside it that are still open stay open.
      remove(at);
      return null;
    }
    if (name === "li") return endNamed(name, (other, state) => other === "ol" || other === "ul" || state & SCOPE);
    if (name === "p") return endNamed(name, (other, state) => other === "button" || state & SCOPE);
    if (flagsOf(name) & TABLE_PART || name === "table") return endNamed(name, inTable);
    if (name === "template") return endNamed(name, () => false);
    if (name === "head") return topName() === "head" ? endNamed(name, inScope) : null;
    if (BLOCK_ENDS.has(name)) return endNamed(name, inScope);
    return endNamed(name, (_, state) => state & SPECIAL);
  }

  /** Ends what a start tag of `name` ends. False when the tag does nothing. */
  function makeRoom(name, state) {
    if (topName() === "head" && !(state & IN_HEAD)) endFrom(names.length - 1, false);
    if (state & TABLE_PART) {
      const at = find((other) => other === "table" || other === "template", () => false);
      if (at < 0) return false;
      if (names[at] === "template") {
        stopped = true;
        return true;
      }
      const isIn = (other) =>
        other === "table" ||
        (ROW_GROUPS.has(other) && (name === "tr" || name === "td" || name === "th")) ||
        (other === "tr" && (name === "td" || name === "th")) ||
        (other === "colgroup" && name === "col");
      endFrom(find(isIn, () => false) + 1, false);
      // These start by themselves.
      const imply = (other) => push(other, ~kinds.length, flagsOf(other));
      if (name === "col" && topName() === "table") imply("colgroup");
      if ((name === "tr" || name === "td" || name === "th") && topName() === "table") imply("tbody");
      if ((name === "td" || name === "th") && topName() !== "tr") imply("tr");
      return true;
    }
    if (topName() === "colgroup" && name !== "template") endFrom(names.length - 1, false);
    const isItem = name === "li" || name === "dd" || name === "dt";
    // Without a document type, a table can be in a paragraph.
    if (state & ENDS_P && !isItem && (name !== "table" || hasDoctype)) endP();
    if (HEADINGS.has(name) && HEADINGS.has(topName())) endFrom(names.length - 1, false);
    if (isItem) {
      const same = name === "li" ? (other) => other === "li" : (other) => other === "dd" || other === "dt";
      const at = find(same, (other, its) => its & SPECIAL && other !== "address" && other !== "div" && other !== "p");
      if (at >= 0) endFrom(at, false);
      endP();
    }
    if (name === "option" || name === "optgroup") {
      if (topName() === "option") endFrom(names.length - 1, false);
      if (name === "optgroup" && topName() === "optgroup") endFrom(names.length - 1, false);
    }
    if (name === "hr" && isOpen("select")) while (topName() === "option" || topName() === "optgroup") endFrom(names.length - 1, false);
    if (name === "button") {
      const at = findNamed("button");
      if (at >= 0) endFrom(at, false);
    }
    if (name === "a" || name === "nobr") {
      const at = names.lastIndexOf(name);
      if (at < 0) endFormatting(name);
      else if (at > states.findLastIndex((other) => other & MARKER)) {
        noteCut(at);
        // Out of reach, inside a table, it is no longer open all the same.
        if (endFormatting(name) === false && name === "a") remove(at);
      }
    }
    if (name === "table" && TABLE_CONTEXT.has(topName())) endFrom(names.lastIndexOf("table"), false);
    if (/^r(?:b|p|t|tc)$/.test(name) && isOpen("ruby")) while (/^r(?:b|p|t|tc)$/.test(topName())) endFrom(names.length - 1, false);
    return true;
  }

  let i = 0;
  while (!stopped && i < text.length) {
    const gap = i;
    while (isSpace(text.charCodeAt(i))) i++;
    while (fixing.length && !starts.includes(fixing[fixing.length - 1])) fixing.pop();
    const pending = (unended.at(-1) ?? null) !== null;
    isFixed = keeper >= 0 || pending || fixing.length > 0;
    // Whitespace starts them again as text does.
    if (pending && i > gap && !TABLE_CONTEXT.has(topName())) reopen();
    if (i >= text.length) break;
    if (names.length > MAX_OPEN) {
      stopped = true;
      add(EMPTY, i, i);
      break;
    }

    const start = i;
    const next = text.charCodeAt(i + 1);
    if (!startsTag(text, i)) {
      let end = text.indexOf("<", i + 1);
      while (end >= 0 && !startsTag(text, end)) end = text.indexOf("<", end + 1);
      if (end < 0) end = text.length;
      while (isSpace(text.charCodeAt(end - 1))) end--;
      i = end;
      if (topName() === "head" || topName() === "colgroup") endFrom(names.length - 1, false);
      if (TABLE_CONTEXT.has(topName())) misplace();
      else reopen();
      hasRoot = hasBody = true;
      add(TEXT, start, end);
      continue;
    }

    const isEnd = next === 47;
    if (next === 33 || next === 63 || (isEnd && !isLetter(text.charCodeAt(i + 2)))) {
      if (text.startsWith("<!--", i)) i = commentEnd(text, i);
      else i = past(text, ">", i + 1);
      if (!hasRoot && /^<!doctype/i.test(text.slice(start, start + 9))) hasDoctype = true;
      add(isEnd && i === start + 3 ? IGNORED : COMMENT, start, i);
      continue;
    }

    TAG_NAME.lastIndex = i + (isEnd ? 2 : 1);
    const name = TAG_NAME.exec(text)[0].toLowerCase();
    i = tagEnd(text, TAG_NAME.lastIndex);
    if (i < 0) {
      i = text.length;
      add(EMPTY, start, i);
      break;
    }

    if (isEnd) {
      if (name === "body" || name === "html") {
        const at = names.indexOf(name);
        add(END, start, i, BLOCK, at < 0 ? -1 : starts[at]);
        continue;
      }
      if (name === "br" || (name === "p" && findNamed("p", (other, state) => other === "button" || state & SCOPE) < 0)) {
        // These make an element.
        if (TABLE_CONTEXT.has(topName())) misplace();
        if (name === "br") reopen();
        else hold();
        add(EMPTY, start, i, name === "p" ? BLOCK : 0);
        continue;
      }
      const state = flagsOf(name);
      const its = endTag(name);
      if (its === null) add(IGNORED, start, i);
      else if (its < 0) add(EMPTY, start, i, state & BLOCK);
      else add(CLOSE, start, i, name === "head" && headLeaks ? 0 : flags[its], its);
      continue;
    }

    let state = flagsOf(name);
    const inTemplate = isOpen("template");
    if (name === "html" || name === "head" || name === "body") {
      const ignored = inTemplate || (name === "html" ? hasRoot : name === "head" ? hasHead || hasBody : hasBody);
      hasRoot = true;
      if (name === "body" && !ignored) hasBody = true;
      if (name !== "html" && !ignored) hasHead = true;
      if (!ignored && name === "body" && topName() === "head") endFrom(names.length - 1, false);
      if (ignored) {
        add(IGNORED, start, i);
        continue;
      }
      hold();
      add(OPEN, start, i, headLeaks ? 0 : state);
      push(name, kinds.length - 1, state);
      continue;
    }
    hasRoot = true;
    if (!(state & IN_HEAD)) hasBody = true;

    if (name === "frameset" || name === "plaintext") {
      stopped = true;
      add(EMPTY, start, i);
      continue;
    }
    // A frame belongs in a frameset, after which nothing is read.
    if (name === "frame" || (name === "form" && hasForm && !inTemplate)) {
      add(IGNORED, start, i);
      continue;
    }
    // Parsers differ on what else a select can hold.
    if (isOpen("select") && !SELECT_CONTENT.has(name)) fixInside(names.lastIndexOf("select"));
    if (!makeRoom(name, state)) {
      add(IGNORED, start, i);
      continue;
    }
    const inTableItself = TABLE_CONTEXT.has(topName());
    const belongs = state & TABLE_PART || IN_TABLE.has(name) || (name === "input" && HIDDEN_INPUT.test(text.slice(start, i)));
    if (inTableItself && !belongs) misplace();
    if (!(inTableItself && belongs) && !(state & (BLOCK | NOT_REOPENING) && !REOPENING.has(name))) reopen();
    // The rest can't be read, so what this is isn't known either.
    if (state & BLOCK && !stopped) hold();

    if (name === "svg" || name === "math") {
      const end = foreignEnd(text, start);
      if (end < 0) {
        stopped = true;
        add(EMPTY, start, start);
        continue;
      }
      i = end;
      add(EMPTY, start, i);
    } else if (state & OPAQUE) {
      const end = contentEnd(text, i, name);
      const inside = [i, end];
      i = end < text.length ? tagEnd(text, end + name.length + 2) : end;
      if (i < 0) i = text.length;
      if (name === "noscript") {
        const inHead = topName() === "head";
        if (inHead && isMetadata(text.slice(...inside))) state |= HIDDEN;
        else if (inHead) headLeaks = true;
        // Without scripting it is read as tags, and can end elsewhere.
        if (leaksOut(text.slice(...inside))) stopped = true;
      }
      add(name === "script" || name === "style" ? RAW : EMPTY, start, i, state);
      if (kinds[kinds.length - 1] === RAW) content.set(kinds.length - 1, inside);
    } else if (state & VOID) add(EMPTY, start, i, state);
    else if (name === "form" && inTableItself) {
      hasForm = true;
      add(EMPTY, start, i, state);
    } else {
      if (name === "form" && !inTemplate) hasForm = true;
      add(OPEN, start, i, state);
      push(name, kinds.length - 1, state);
      if (keeper < 0 && (state & VERBATIM || SHOWS_SPACE.test(text.slice(start, i)))) keeper = kinds.length - 1;
    }
  }
  for (let at = 0; at < names.length; at++) noteCut(at);
  fixed.push(stopped || isFixed);
  for (const t of tagless) fixed[t] = true;
  for (const [first, last] of merged(fixedRanges)) fixed.fill(true, first, last);
  return { kinds, from, to, flags, owner, holds, content, tagless, fixed, rootHolds };
}
