// Shows one page in a WKWebView, the engine the app's window uses on macOS,
// until run.js ends it. The window opens without taking focus, and stays above
// other windows and lets clicks through: once a window is covered, macOS soon
// drops its page to background priority, which is several times slower than
// the app in use. If it is covered or off screen anyway (a locked screen), it
// exits with status 3, so no such figures are reported.
//
//   swiftc -O webview.swift -o webview && ./webview <url>
import AppKit
import WebKit

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
// No App Nap: it would slow the page's timers.
let activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "benchmark")

let frame = NSRect(x: 80, y: 80, width: 800, height: 600)
let window = NSWindow(contentRect: frame, styleMask: [.titled], backing: .buffered, defer: false)
window.title = "Marasi Prettify benchmark"
let configuration = WKWebViewConfiguration()
configuration.websiteDataStore = .nonPersistent()
let view = WKWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: configuration)
window.contentView = view
window.level = .floating
window.ignoresMouseEvents = true
window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
window.orderFrontRegardless()
view.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
let started = Date()
let watch = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in
	// The first second is the window opening.
	if window.occlusionState.contains(.visible) || Date().timeIntervalSince(started) < 1 { return }
	exit(3)
}
app.run()
