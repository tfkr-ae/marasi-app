# Extension interfaces make no requests, but can leak what they read

An extension interface makes no request itself, whatever permissions its extension has: its page's policy refuses them. One that needs to send a request calls its own Extension route, where the `network` permission applies and Marasi blocks its own control listener. So `network` is about the extension's Lua only.

That is no promise that data stays in. A browser has more ways out than a policy closes: a connection opened ahead of time (`<link rel="preconnect">`), whose host name can carry data, WebRTC, and a link's address. So the approval says it instead. Both prompts that approve an interface warn "Can send project data outside Marasi" when it has any permission that reads some, on every platform, and say to approve it only for an author the researcher trusts.

A link opens in the default browser at once, only straight after a click or key press in the interface, only while it is on screen, not under a dialog, and one a second. The app can tell that the researcher clicked or pressed a key in the interface a moment ago, but not what they meant. The SDK has no method that opens a web address, so that one opens only by a link the page shows.

**Tried, and taken out on 2026-12-29.** At first the app closed what it could: private WebKit switches and a content rule on macOS, Chromium's preferences on Windows, settings on Linux, a proxy that nothing answers at on the phones, WebRTC deleted from every frame, and link items taken out of the browser's menus. All of that was for the whole web view, or for every frame in it, so it also hit the app's own tools: Interactsh got no callbacks while an interface ran, CyberChef's links opened nothing on Windows, and Excalidraw couldn't paste a picture there. Much of it hung on private or undocumented parts of the platforms, and it still wasn't complete: Android looks up a `dns-prefetch` name whatever the app does.

**Considered options:**

- **Closing the ways out in each interface's own view** (see the ADR of 2026-12-29), where the tools wouldn't notice. Rejected, since it still can't be complete, and a promise that mostly holds is worse than a plain warning.
- **Asking before each link opens.** Rejected, since a link is only one of the ways out.
- **Letting an interface with `network` make requests itself.** Rejected because they would skip Marasi's control listener block, and the policy would then differ between extensions.
