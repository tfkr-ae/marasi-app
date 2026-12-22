# The app prettifies bodies itself, changing only whitespace

The app formats bodies in a web worker with its own scanners, one per format, and no longer shows the copies Marasi makes at capture. Formatting is a display concern, so the proxy should only store what it captured. Marasi's copies were also wrong: it decodes and re-encodes JSON, which rounds large integers, drops duplicate keys, escapes `<`, `>` and `&`, and sorts keys. A researcher must be able to trust and copy what is on screen, so a scanner may only add or remove whitespace between tokens, with one exception below. When any other character changes, that counts as a failure, and the app shows the raw text.

That runtime check does not prove a formatter right. A prototype scanner broke 940 of the 49,134 test262 files it was compared on, purely by where it put whitespace, and the check would have passed all of them. The standard suites (test262, JSONTestSuite, html5lib-tests, css-parsing-tests and the W3C XML suite) are therefore the gate, comparing what a reference parser reads before and after.

## Considered options

- **Prettier.** Rejected: it rewrites code (quotes, parentheses, semicolons), and took 2.5 s on a 2.6 MB bundle in JavaScriptCore.
- **js-beautify.** Rejected: 431 ms on that bundle against 54 ms for the prototype scanner, and it formats only JavaScript, CSS and HTML.
- **acorn and astring.** Rejected: printing from a syntax tree loses comments and the source's own spelling, and a truncated body doesn't parse.
- **`JSON.parse` and `JSON.stringify`.** The fastest for JSON, but rejected: they round large integers and drop duplicate keys, as Marasi did.

**Exception, for reading only (2026-12-23):** in a read-only pane, the escapes of visible characters show as those characters: JSON's `\u0627` as ا and `https:\/\/` as `https://`, and `&#1575;` in XML and HTML as ا (with HTML 4's names, such as `&eacute;`). Many servers escape all non-Latin text, and Marasi's copies, which decoded it, were readable. The value is the same. Escapes that have a meaning, hide something or could mislead stay: `<`, `>`, `&` and quotes, the slash of `<\/script>`, controls, spaces, zero-width characters, direction overrides, and half a surrogate pair. A text that is sent never changes this way. Raw shows how it was spelled, and Compare shows two spellings of one character as equal.

**Consequences:** we own the hard parts of each grammar, such as telling a JavaScript regular expression from a division. Marasi stops storing its copies in a later change of its own; the app works with services that still send them.
