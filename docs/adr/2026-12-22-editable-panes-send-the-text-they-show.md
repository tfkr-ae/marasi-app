# Editable panes send the text they show, prettified or not

Turning Prettify on in an editable pane (a Launchpad draft, a held Checkpoint item, an injected message, an Armory template) is an ordinary edit: it marks the text edited, Revert undoes it, and the prettified text is what gets sent. We considered sending the original bytes while a prettified body had no other edit, so that looking at it never changed the request. We rejected that because the researcher would send something other than what was on screen.

Added whitespace can matter to the receiver, for example in a signed body. So editable panes start raw whatever the global Prettify default says. They don't offer Prettify where a line break changes the meaning: form bodies, NDJSON bodies, and SSE and NDJSON messages. JSON that arrived on one line goes back to one line when Prettify is turned off, with any edits kept.

Two more cases aren't offered it, or stay as they are. A text with U+FFFD stands for bytes that weren't UTF-8, and sending it would change those too. JSON with a second value on a later line, or with a comment, stays as it is, because its line breaks could mean something although its type says JSON.

Prettify changes the body and never the head. Marasi sets `Content-Length` on an HTTP/1.1 message as it goes out, but sends an HTTP/2 message's `content-length` as typed, so there the researcher corrects it, as after any other edit.

In an Armory template, `@@…@@` markers with their calls, `{{…}}` actions and escapes never change, but what a payload puts in their place can't be known. So whitespace changes only where it would with the fallback there and with a plain name there, and never between a marker and what it touches unless that is a bracket, comma, colon or semicolon. A payload that opens or closes a string or tag by itself still changes how the text after it reads, added whitespace included. A template with branches or loops (`{{if}}`, `{{range}}`) stays as it is, because each can hold half a string.
