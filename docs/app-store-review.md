# Notes for App Review

A draft for App Store Connect, under App Review Information → Notes. Nothing sends it: whoever submits the build pastes it, and adds the address and password of a Marasi service that App Review can reach.

## Text to paste

> Marasi is a client for the user's own Marasi service, a web security testing proxy that they run on their own computer or server. The app does nothing until it is paired with one, in Connections. A service for this review: [address] / [password].
>
> **Extensions.** A project on that service can have extensions. An extension's code runs on the service, not in the app. An extension can also bring an "interface": one HTML page that shows its results inside the app.
>
> **Where interfaces come from.** Only from the Marasi service that the user paired with, for an extension that is installed in their own project there. The app has no store, catalogue, directory or search for extensions. It doesn't sell, recommend or download any from us or from anyone else.
>
> **Off by default.** On iPhone and iPad no interface runs until the user turns on Settings → Extensions → Extension interfaces. Turning it off stops every open one at once. The rest of the app doesn't depend on it.
>
> **Asked first.** With the setting on, no interface runs on the device before the user has approved it, in a prompt that shows what the extension may do. The app asks again when the page's content changes or it needs another permission. The one exception is an extension that the user is developing: its new versions run without asking while they add no permission.
>
> **What an interface can do.** It is HTML and JavaScript run by WebKit in a web view of its own, in a sandboxed frame with a content policy that blocks network requests. The approval prompt warns when it could still send project data out. It has no access to native code or iOS APIs, such as the camera, location, contacts or files. It reaches the user's project only through a fixed list of operations, each checked against the permissions the user approved. Its links open in the browser. For an extension that wasn't approved to send data out, the app shows the address and asks first.
>
> **To see one:** pair the app, open Extensions, tap Open Settings beside "Interfaces are off", and turn on Extension interfaces. Go back to Extensions, choose "Interface Example", tap Open, and approve it.

## Before submitting

- Install the example extension on the review service: `node frontend/interface-checks/packages.js DIR` makes the package.
- Check each statement against the build. The guidelines closest to this are 2.5.2 (downloaded code) and 4.7 (HTML5 mini apps and plug-ins).
- `docs/agents/maps/extensions.md` ("The interface") says how each part works.

## If App Review objects

The app works without interfaces: with the setting off, extensions still run on the service, and their actions, routes, settings and logs stay in the app. To ship without the choice, have `interfacesMayRun` (`frontend/src/lib/extensions/interface/mayRun.js`) refuse iOS, and remove the setting and the strip that leads to it.
