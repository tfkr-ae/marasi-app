# HTTP and Raw are views of one Launchpad draft

The Launchpad can send a draft as HTTP, which Marasi parses and corrects, or as a raw launch, whose exact bytes go straight to the launch target. The request bar's **HTTP | Raw** chooses which. They are two views of one draft: the same text in the same editor, with one cursor and one undo history, so an edit follows the researcher to whichever view suits it. The view is one of the draft's send settings.

We considered a separate raw payload beside the HTTP draft. We rejected it because the two would drift apart, and the researcher would have to remember which one Launch sends.

This extends [Editable panes send the text they show](2026-12-22-editable-panes-send-the-text-they-show.md):

- **Raw shows what HTTP hides.** Each line's own ending shows after it, and hidden headers show. A click on an ending changes it (CRLF, LF, CR), as an ordinary edit.
- **Raw changes nothing by itself.** `Content-Length` follows typing in HTTP and never in Raw, and Raw doesn't offer Prettify. The request's foot points out a length that doesn't match, and it is sent as written.
- **An unedited entry sends its stored bytes.** Decoding them as text can lose some (bytes that aren't UTF-8, a byte order mark), so a raw launch sends the text only once it differs from the entry's.

**A draft is dirty** when its text differs from its entry's, line endings aside, or when it was edited in Raw and its line endings differ too. An edit in HTTP that only changes line endings still leaves it clean: Marasi writes those itself, and an entry comes back with other ones than were typed. A draft edited in Raw stays dirty when it is read in HTTP. Every guard (picking, moving, removing, deleting, switching projects and quitting) asks this one rule, which lives in the store.

**Consequences:** editing an entry whose bytes aren't text replaces those bytes with what the text shows, U+FFFD, in either view. Writing them needs a view of its own, which must be another view of this draft.
