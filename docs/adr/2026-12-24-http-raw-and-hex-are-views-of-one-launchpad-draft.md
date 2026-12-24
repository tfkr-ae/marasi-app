# HTTP, Raw and Hex are views of one Launchpad draft

The Launchpad can send a draft as HTTP, which Marasi parses and corrects, or as a raw launch, whose exact bytes go straight to the launch target. The request bar's **HTTP | Raw | Hex** chooses which; Raw writes the bytes as text and Hex as hex, and both send them the same way. They are views of one draft. HTTP and Raw are the same text in the same editor, with one cursor and one undo history, and an edit follows the researcher to whichever view suits it. The view is one of the draft's send settings.

We considered a separate raw payload beside the HTTP draft. We rejected it because the two would drift apart, and the researcher would have to remember which one Launch sends.

This extends [Editable panes send the text they show](2026-12-22-editable-panes-send-the-text-they-show.md):

- **Raw shows what HTTP hides.** Each line's own ending shows after it, and hidden headers show. A click on an ending changes it (CRLF, LF, CR), as an ordinary edit.
- **Raw changes nothing by itself.** `Content-Length` follows typing in HTTP and never in Raw, and Raw doesn't offer Prettify. The request's foot points out a length that doesn't match, and it is sent as written.
- **In Hex, the bytes are the draft.** Hex launches what it holds, and an unedited entry opens there with its stored bytes. Hex that isn't whole (a byte with one digit, or something else than hex) can't be launched.
- **An edit in Hex is an edit of the text too.** The text editor stays mounted under Hex and takes each change as an ordinary edit, so undo in HTTP and Raw takes it back. Hex has its own undo while it is open. Its rows are laid out again after an edit, which changes only the space between bytes.
- **Bytes that text can't hold stay in Hex.** Text can hold them when decoding and encoding them gives the same bytes; a byte that isn't UTF-8 and a leading byte order mark fail that, while a U+FFFD that was sent passes. Otherwise HTTP, Raw and turning Advanced off are refused with a short reason. The text editor never gets such bytes, so it can't undo to a text that stands for other ones. With Advanced on, an entry like that opens in Hex by itself, as an edit of its text would replace its bytes without a word.

**A draft is dirty** when its text differs from its entry's, line endings aside, or when it was edited in Raw or Hex and its bytes differ. An edit in HTTP that only changes line endings still leaves it clean: Marasi writes those itself, and an entry comes back with other ones than were typed. A draft edited in Raw or Hex stays dirty when it is read in HTTP. Every guard (picking, moving, removing, deleting, switching projects and quitting) asks this one rule, which lives in the store.

**Consequences:**

- With Advanced on, an entry whose bytes aren't text can only be sent raw. To send it as HTTP, turn Advanced off while another entry is open: it is then sent as before, with U+FFFD in place of what isn't UTF-8 (a joined streamed request keeps its bytes).
- Turning Advanced off is also refused for unsaved bytes in another launchpad, which a plain launch from there would replace. Unedited ones don't count: they are read again from their entry.
- Undo in Raw can't go back past the first text the editor could hold.
