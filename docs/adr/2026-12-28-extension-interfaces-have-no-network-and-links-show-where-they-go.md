# Extension interfaces have no network, and links show where they go

The approval prompt warns that an extension can send project data outside Marasi only when it has `network` or `hooks:write`. An extension interface must not break that promise, so it has no network of its own, whatever permissions its extension has. One that needs to send a request calls its own Extension route, where `network` applies and Marasi blocks its own control listener.

A frame's policy doesn't stop a connection made ahead of time, such as `<link rel="preconnect">`, and the name it goes to can carry data. The desktops turn that off in the web view, and check that it took: where it didn't, interfaces don't open. macOS has the switch from 13.3 on, so interfaces need that. Its switch for name lookups does nothing, so a content rule blocks those from every frame.

**iOS and Android don't stop it** (changed 2026-12-29). An interface there can put project data in a host's name, about 150 bytes at a time, for whoever runs that domain's DNS server. Neither has a setting for it that an app may use. So on both, the prompts that approve an interface warn that it can send project data outside Marasi when it has any permission that reads some. Links still show where they go first.

At first a proxy that nothing answers at closed the whole web view while an interface ran. That closed most of it on iOS, and all but `<link rel="dns-prefetch">` on Android. But it is one web view: Interactsh got no callbacks meanwhile, and going to Interactsh or CyberChef had to stop every interface. The app's own tools must not get worse because of extensions, so it is gone.

An address can carry data too. A link to `https://example.com/?d=…` hands a captured request to whoever runs that server. The SDK therefore has no method that opens a web address, and `marasi.ui.open` takes only the five in-app targets. Clicking a link still works, because researchers expect it to, and the app opens it in the default browser:

- With `network` or `hooks:write`, it opens straight away, since the researcher was already warned.
- With neither, the app first shows the full address with Open, Copy and Cancel.

Only `http` and `https` links open, only straight after a click or key press in the interface, only while it is on screen, and with one prompt at a time.

The app can tell that the researcher clicked or pressed a key somewhere in the interface a moment ago: the browser marks the app's own frame around it, and no script can set that mark. It can't tell what they clicked, or whether they meant to. So the mark keeps an interface from asking, copying or saving by itself, and does not replace the prompt.

The browser has its own ways with a link, which no page hears of: "Download Linked File", "Save link as" and "Search" in its menu, a middle click in a frame inside the interface, a force click's preview, and dropping the link on the app. Each could send the address with no question asked, so the desktop apps take them away while an interface is on screen: a frame's menu keeps only what copies, pastes and edits, nothing opens a window, and the app's page can't be taken anywhere else. With none on screen, Interactsh and CyberChef have all of it. What a researcher does with a copied link, or one dragged into another app, is theirs.

The prompt is there because the app can't reliably tell a real click from a faked one: the extension's code runs in the same frame as the link and can fake the click, or put data in the address of a link that is really clicked.

**Considered options:**

- **Opening every clicked link straight away.** Rejected because any extension with `traffic:read` could leak data through a link, so the approval prompt would have to warn about nearly all of them.
- **No links at all.** Rejected because links to documentation and references are ordinary, and copying the address by hand is a poor substitute.
- **Closing a phone's web view to all but Interactsh's and CyberChef's hosts.** Rejected because CyberChef can ask any host and Interactsh can use a server of the researcher's own, and because anyone can read the lookups of an Interactsh domain.
- **Interfaces off on phones.** Rejected because the warning is honest, and an extension that reads traffic is usually trusted with it.
- **Letting an interface with `network` make requests itself.** Rejected because they would skip Marasi's control listener block, and the frame's policy would then differ between extensions.
