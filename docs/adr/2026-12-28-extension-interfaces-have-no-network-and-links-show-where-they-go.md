# Extension interfaces have no network, and links show where they go

The approval prompt warns that an extension can send project data outside Marasi only when it has `network` or `hooks:write`. An extension interface must not break that promise, so it has no network of its own, whatever permissions its extension has. One that needs to send a request calls its own Extension route, where `network` applies and Marasi blocks its own control listener.

An address can carry data too. A link to `https://example.com/?d=…` hands a captured request to whoever runs that server. The SDK therefore has no method that opens a web address, and `marasi.ui.open` takes only the five in-app targets. Clicking a link still works, because researchers expect it to, and the app opens it in the default browser:

- With `network` or `hooks:write`, it opens straight away, since the researcher was already warned.
- With neither, the app first shows the full address with Open, Copy and Cancel.

Only `http` and `https` links open, only while the interface is on screen, and with one prompt at a time.

The prompt is there because the app can't reliably tell a real click from a faked one: the extension's code runs in the same frame as the link and can fake the click, or put data in the address of a link that is really clicked.

**Considered options:**

- **Opening every clicked link straight away.** Rejected because any extension with `traffic:read` could leak data through a link, so the approval prompt would have to warn about nearly all of them.
- **No links at all.** Rejected because links to documentation and references are ordinary, and copying the address by hand is a poor substitute.
- **Letting an interface with `network` make requests itself.** Rejected because they would skip Marasi's control listener block, and the frame's policy would then differ between extensions.
