# Extension interfaces run in a double sandboxed frame behind the app's bridge

An extension interface is someone else's JavaScript inside a web view that can call the app's native code and holds the service's token. The app therefore runs it in two nested `srcdoc` frames, both `sandbox="allow-scripts"` with an opaque origin. The outer frame is the app's own: its Content Security Policy blocks every frame navigation, which the app's page can't do itself because CyberChef, PDF previews and Interactsh need frames. The inner frame holds the extension's single HTML file, under a policy that allows inline scripts and styles, `data:` and `blob:` images and fonts, and no network.

The interface's only way out is one `MessageChannel` port per mount, handed over once and closed on a second load, a reload, a disable, or a project or connection change. The app's bridge answers it from a fixed list of operations, each naming the permission it needs, and refuses anything else. The bridge adds the Project token and Extension token; the interface never sees them or the bearer token.

Policy and sandbox don't cover everything, so each platform also closes its own gaps before any interface can open there: Wails' runtime endpoint refuses calls that come from a frame, WebRTC (which ignores the policy) is off in frames, so are connections opened ahead of time (`<link rel="preconnect">` ignores it too, and a host name can carry data), camera, microphone, location and similar requests are denied, and Android's JavaScript interfaces, which every frame can reach, are replaced with a listener limited to the app's own page.

**Considered options:**

- **One sandboxed frame.** Rejected because the frame could navigate itself, which reaches Wails' runtime endpoint and carries data out in an address.
- **Marasi enforcing an interface's permissions**, with the app marking calls made for an extension. It would hold for every client, but it needs permission checks across most of the control API to guard code that only this app runs, and that has no other way to reach the service.
- **The control API's own shapes, or new ones, for the SDK.** Rejected in favour of the Lua API's names, arguments and results, so authors learn one API.

**Consequences:**

- A mistake in the bridge's list is a hole in the permissions, so it is tested with a hostile extension on every platform.
- What the control API can't do for an extension is left out of the SDK: launches tagged with the extension, and scope rules it owns. An interface calls its own Extension route for those.
- Keys pressed in the frame don't reach the app. The app gives the SDK the keys bound to global actions and to the interface's own menu (Reload and Manage), and runs only those when the SDK passes them back, while that interface is on screen and focused. An extension can fake such a key press; no global action deletes data or sends it out.
