# Each extension interface has a web view of its own

An extension interface was a frame of the app's page. A page and its frames share a thread, except where a browser decides otherwise, so an endless loop in an interface froze the whole app: always on macOS, Linux, iOS and Android, and sometimes on Windows. Any two interfaces could also send each other messages. So each now runs in a native web view of its own, laid over the place of its page. One that hangs shows "Interface not responding" with Reload, and nothing else notices.

Wails has one web view a window, so the app makes these itself, with public API but for one call (below): a second WKWebView, WebKitWebView, WebView2 or Android WebView. Each has a process of its own. On Android that takes a profile of its own as well, since the web views of one profile share a process. Interfaces need a WebView that has profiles there; the app itself doesn't.

**In the view** is the app's own small page (`relay.js`), and in its sandboxed frame the extension's. Only the app's page has a way out of the view, which takes and gives texts, and each text carries a key that the extension's frame can't know. The bridge, the permissions and the port for real key presses are what they were (the ADR of 2026-12-28 about the sandbox).

**Over the page.** The app's page can't draw on top of a native view. So a toast gets a hole in the view, through which it shows and takes clicks, and while a menu, a dialog or a sheet is open the view goes right behind the page, whose web view draws no background there, so the interface shows through, dimmed and still running. Only the order of two views changes, so nothing has to be drawn or waited for. macOS has no public way to make a web view see-through: there it takes `_setDrawsBackground:`, as Wails does behind a build tag. Without it, an interface would be blank while something covers it. On Windows and Linux the page's blur doesn't reach what is behind it. A view that isn't on screen goes behind the page too: a hidden one would be put to sleep.

**In Go, not in C.** The Linux, macOS and iOS views call the system's libraries from Go with `purego`, as Wails' own cgo-free backends do, and the Windows one calls WebView2 over COM. Android's is Java, beside the app's activity. The tables these calls go through are written as Go structs, as the systems' own headers have them. The compiler can't check such calls, so `scripts/check-views.sh` opens real views and looks at the screen, on macOS, Windows and Linux, nightly. The phones have to be seen working after an update of Wails or of the system's web view.

**Consequences:**

- The guard that kept an interface from starting again after it froze the app is gone. One that hangs out of sight is stopped after half a minute, since it can keep a processor core busy, and no longer starts with the project.
- The server build, whose page is in the researcher's own browser, still uses frames. `scripts/check-interfaces.sh` runs on that, so it checks all but the native part.
- Each open interface costs a process.

**Considered options:**

- **Frames, with the guard.** Rejected because an interface must never lock up the app.
- **A picture of the interface while something covers it.** Shipped first, and replaced: it stood still, came late, and flashed the page's colour.
- **The app's page always on top, passing input down.** Rejected because Windows then needs another way of hosting the app's page, without touch, drag and drop or screen readers, for all pages.
- **A window of its own for each interface.** Rejected because it is a page of the app, and phones have one window.
- **C and Objective-C for the native part.** Written first, and replaced, to have no C to maintain.
- **Rust or Zig.** Rejected: the same calls, with another compiler in every build.
