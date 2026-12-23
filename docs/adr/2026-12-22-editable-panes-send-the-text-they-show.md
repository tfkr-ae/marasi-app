# Editable panes send the text they show, prettified or not

Turning Prettify on in an editable pane (a Launchpad draft, a held Checkpoint item, an injected message, an Armory template) is an ordinary edit: it marks the text edited, Revert undoes it, and the prettified text is what gets sent. We considered sending the original bytes while a prettified body had no other edit, so that looking at it never changed the request. We rejected that because the researcher would send something other than what was on screen.

Added whitespace can matter to the receiver, for example in a signed body. So editable panes start raw whatever the global Prettify default says. They don't offer Prettify where a line break changes the meaning: form bodies, NDJSON bodies, and SSE and NDJSON messages. JSON that arrived on one line goes back to one line when Prettify is turned off, with any edits kept.

Two more cases aren't offered it, or stay as they are. A text with U+FFFD stands for bytes that weren't UTF-8, and sending it would change those too. And a body whose whitespace could mean something stays as it is, whatever its type says.

**When in doubt, the text stays** (2026-12-22). This is a tool for testing, so a body often isn't what its type says, and a prettified one is sent. These are left alone:

- A body still in chunks under `Transfer-Encoding`: the sizes would be wrong. Read-only panes don't prettify it either, as nothing on screen would say that it isn't the body itself.
- JSON that is anything but one JSON value, whole or cut short: a second value (NDJSON, a length ahead of a record), a call around it (JSONP), a request after it, a comment, or words with only whitespace between them, such as an injection without quotes (`{"id": 1 OR 1=1}`).
- In the other formats, a length on a line of its own or a multipart boundary ahead of the body, a guard such as `)]}'` or `for(;;);`, or another HTTP message in it.

Where Prettify would change nothing, for one of these reasons or because the text is laid out already, its button isn't shown (user, 2026-12-22).

Strings in single quotes and backticks are JSON strings here, as some servers take them. A wrong `Content-Length` doesn't stop Prettify, and it stays as it is.

**Content-Length follows Prettify** (user, 2026-12-22). Prettify, and turning it off, also set `Content-Length` to the new body's length in bytes, in the same undo step and in plain sight. It is the one thing they change in a head. Marasi corrects it on an HTTP/1.1 message as it goes out, but sends HTTP/2's as typed, and a server refuses a wrong one. It changes only when it was right before: one field, a plain number, equal to the body's length, and no `Transfer-Encoding`. Any other may be wrong on purpose, for a request smuggling test. Typing in the body does the same, by the same rule (user, 2026-12-23): the field changes in the same edit, and undo takes back both. Typing in an Armory template does it too, by the rule below.

**An edit keeps the line endings it doesn't touch** (user, 2026-12-22). CodeMirror holds every line break as LF, so typing one character used to send a head with bare LFs. The app now keeps each break's own ending beside the document and puts it back when the text is sent: CRLF, LF and a lone CR alike, mixed or not. A new break takes the ending of the line it is added to; the body has its own, LF when it has none. A head that has no line break yet, as in an empty Armory template, gets CRLF, and a new launchpad starts from a text with CRLFs. A body whose breaks are all CRLF is prettified with CRLF.

In an Armory template, `@@…@@` markers with their calls, `{{…}}` actions and escapes never change, but what a payload puts in their place can't be known. So whitespace changes only where it would with the fallback there and with a plain name there, and never between a marker and what it touches unless that is a bracket, comma, colon or semicolon. A payload that opens or closes a string or tag by itself still changes how the text after it reads, added whitespace included. A template with branches or loops (`{{if}}`, `{{range}}`) isn't offered it, because each can hold half a string. `Content-Length` follows Prettify and typing there too, unless a marker or action is in the field itself. The body then counts as Marasi sends it with every payload at its fallback (user, 2026-12-23): when the length is right for those, Marasi sets it for each request of an HTTP/2 run, and else sends it as typed, as it may be wrong on purpose. It always sets it on HTTP/1.1.
