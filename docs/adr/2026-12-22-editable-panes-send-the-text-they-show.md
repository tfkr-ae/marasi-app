# Editable panes send the text they show, prettified or not

Turning Prettify on in an editable pane (a Launchpad draft, a held Checkpoint item, an injected message, an Armory template) is an ordinary edit: it marks the text edited, Revert undoes it, and the prettified text is what gets sent. We considered sending the original bytes while a prettified body had no other edit, so that looking at it never changed the request. We rejected that because the researcher would send something other than what was on screen.

Added whitespace can matter to the receiver, for example in a signed body. So editable panes start raw whatever the global Prettify default says. They don't offer Prettify where a line break changes the meaning: form bodies, NDJSON bodies, and SSE and NDJSON messages. JSON that arrived on one line goes back to one line when Prettify is turned off, with any edits kept.
