# Extension interfaces run in a double sandboxed frame behind the app's bridge

> Since 2026-12-29 each interface has a web view of its own, and the outer frame is that view's page ([Each extension interface has a web view of its own](2026-12-29-each-extension-interface-has-a-web-view-of-its-own.md)). Two interfaces can't pass each other messages any more. The rest holds.

An extension interface is someone else's JavaScript inside a web view that can call the app's native code and holds the service's token. The app therefore runs it in two nested `srcdoc` frames, both `sandbox="allow-scripts"` with an opaque origin. The outer frame is the app's own: its Content Security Policy blocks every frame navigation, which the app's page can't do itself because CyberChef, PDF previews and Interactsh need frames. The inner frame holds the extension's single HTML file, under a policy that allows inline scripts and styles, `data:` and `blob:` images and fonts, and no network.

The interface's only way out is one `MessageChannel` port per mount, handed over once and closed on a second load, a reload, a disable, or a project or connection change. The app's bridge answers it from a fixed list of operations, each naming the permission it needs, and refuses anything else. The bridge adds the Project token and Extension token; the interface never sees them or the bearer token.

Wails' runtime endpoint refuses calls that come from a frame, camera, microphone, location and similar requests are denied, and Android's JavaScript interfaces, which every frame can reach, are replaced with a listener limited to the app's own page. What policy and sandbox don't close, the approval warns of ([Extension interfaces make no requests, but can leak what they read](2026-12-28-extension-interfaces-make-no-requests-but-can-leak.md)).

**Considered options:**

- **One sandboxed frame.** Rejected because the frame could navigate itself, which reaches Wails' runtime endpoint and carries data out in an address.
- **Marasi enforcing an interface's permissions**, with the app marking calls made for an extension. It would hold for every client, but it needs permission checks across most of the control API to guard code that only this app runs, and that has no other way to reach the service.
- **The control API's own shapes, or new ones, for the SDK.** Rejected in favour of the Lua API's names, arguments and results, so authors learn one API.

**Consequences:**

- A mistake in the bridge's list is a hole in the permissions, so it is tested with a hostile extension on every platform.
- What the control API can't do for an extension is left out of the SDK: launches tagged with the extension, and scope rules it owns. An interface calls its own Extension route for those.
- Keys pressed in the frame don't reach the app. The app gives the SDK the keys bound to global actions and to the interface's own menu (Reload and Manage), and runs only those when the SDK passes them back, while that interface is on screen and focused.
- Some global actions could do harm if an extension ran them: Toggle Intercept, Toggle Listener, New Window and Jump to Toast, which can press an Undo. So only a real press runs one, and at most one. Two things have to say it is real:
  - **The SDK.** Before any of the extension's code runs, it opens a second port for presses only, and sends on it only key events the browser marks as trusted, with the key the browser gave them. The extension's code shares that window, but has no way to this port and can't make a trusted event. The interface's own port can't run a shortcut.
  - **The browser.** The outer frame must have been used in the last five seconds (`navigator.userActivation`), the same check as for copying. Chrome, WebView2, WKWebView and WebKitGTK all count a press with ⌘, Ctrl or Alt. None counts Escape, so a shortcut with Escape rests on the SDK alone.
- What a faked press can still do: nothing by itself, whether the interface was never touched, was just clicked, or gets a real press at the same moment. If someone found a way to the port for presses, the browser's check would still stop an interface nobody is using, but for a few seconds after a click or key press faked ones would run, and those with Escape at any time. An interface can still keep a real shortcut from working, by hanging, or by changing its own page's functions, and can talk the researcher into pressing one. It can't turn a key typed in a field into a shortcut: the SDK reads what the key was pressed in with functions taken before the extension's code ran, and the app decides by that.
- An interface that hangs for over five seconds just as a key is pressed loses that press.
- On a phone, the two-finger swipe that opens the Marasi menu goes the way of the key presses, and only as real fingers lift. An extension can still make the app take a real tap for the swipe, so each touch can open the menu once.
