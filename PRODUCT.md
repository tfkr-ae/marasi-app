# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

One Svelte interface in a Wails web view: desktop (macOS, Windows, Linux) and the iOS and Android apps. The phones adapt its layout and touch behaviour; they don't have a separate native design.

## Users

Anyone who tests web and API security by hand: pentesters, bug bounty hunters and AppSec engineers, with no group ranked above the others. What they share is the job: capture an application's traffic, understand it, change and replay requests to test an idea, and keep proof of what they find.

The interface and docs call this person the **researcher**.

The researcher's coding agent works on the same project through the `marasi` CLI. It isn't a user of this interface, but its work appears here live, for the researcher to follow, check and build on.

## Product Purpose

Marasi App is the graphical client for Marasi, an open source application security testing proxy. It takes a researcher from first capture to exported report in one project.

It succeeds when a researcher can follow a lead without losing their place, trust that what they see and send is exact, and hand work between themselves, their agent and their devices without copying anything across.

## Positioning

All three hold together, and none is an extra:

1. **One service, many clients.** The Marasi service owns the proxy and the open project. The app, the CLI, the researcher's agent and their phone work on that project at once, on this machine or a remote one, and each sees the others' changes live. Agents and remote access are core features.
2. **Manual testing.** The workflows are the ones a person drives by hand. Scanning and automatic vulnerability detection are not goals; extensions can add them.
3. **Open and hackable.** MIT licence, a Go library, projects that are plain SQLite files, YAML configuration and Lua extensions.

## Operating Context

- **The work:** set the scope, capture through Chrome or another client, search the traffic, hold and edit it, replay it, run payloads, record findings and test cases with evidence, export a report.
- **The pages:** Home, Ledger, Compass, Checkpoint, Launchpad, Armory, Logbook, Workshop, CyberChef, Excalidraw and Interactsh, plus Settings, Connections and any extension with an interface.
- **On a desktop:** the full workspace. It can start and stop local service instances, open several windows on different connections, and drive Chrome.
- **On a phone or tablet:** a remote client paired by QR code or address and password. It runs no proxy and no local service.
- **With an agent:** requests, launchpad entries, Armory runs, notes, findings and test cases can arrive from the agent while the researcher is working.
- **Alongside:** a browser, a terminal and an agent. Many researchers already know Burp Suite, Caido, ZAP or mitmproxy.

## Capabilities and Constraints

- Handles HTTP/1.1, HTTP/2, WebSockets and streamed traffic (gRPC, gRPC-Web, Connect, SSE and NDJSON).
- The app reaches Marasi only through its control API. A feature the API can't serve is turned off and recorded as a Marasi gap, not rebuilt in the app.
- A service has one project open, and every client of that service shares it.
- Traffic is evidence. Bytes, order, duplicates and line endings matter, so a display change must never pass for the captured or sent text.
- Captured content is untrusted. A rendered response stays offline and scriptless.
- Projects can hold a lot of traffic, so lists and editors must stay responsive at that size.
- Another client can change anything on screen. Live changes must not move rows under the researcher or discard their drafts, selection or scroll position.
- Shortcuts, rail order, column layout and pane sizes are the researcher's own and outlast a restart.
- `GLOSSARY.md` is the one vocabulary for interface copy, including the names its `_Note_` lines protect ("Intercept" in Checkpoint copy).

## Brand Commitments

- **Name:** Marasi (مراسي), Arabic for dockyards: places where ships are received, maintained and dispatched. The page names (Ledger, Compass, Checkpoint, Launchpad, Armory, Logbook, Workshop) are fixed terms.
- **Logo:** `images/logo.svg`.
- **Voice:** terse and factual. Labels, toasts, status lines and empty states use the fewest words that carry the fact, such as "Forwarded 6 · 1 gone".
- **Existing interface rules:** `CODING_STANDARDS.md` and `docs/agents/maps/ui.md` are binding, and tests enforce several of them.

## Evidence on Hand

- User docs and feature screenshots: the `tfkr-ae/marasi-blog` repo, under `content/docs/` and `assets/images/features/`, published at [marasi.app](https://marasi.app).
- Realistic app states: the `verify-marasi` skill runs the app against real captured traffic. Its page guides are in `.agents/skills/verify-marasi/features/`.
- Privacy facts: `PRIVACY.md`. No account, telemetry, analytics or ads.
- **Out of date:** `README.md` and the website's landing page still describe Compass as a Lua extension. It is not one; `GLOSSARY.md` is right.
- **Absent:** no testimonials, user counts, customer names, user research or comparative benchmarks were found. Don't invent any.

## Product Principles

1. **The researcher drives.** The app shows, holds and records. It doesn't decide what is a vulnerability, and nothing discards their work without asking.
2. **One project, many hands.** Design every page for changes arriving from an agent, a CLI or another device. Local and remote connections are equal, and work done elsewhere is as visible and reviewable as work done here.
3. **Exact before pretty.** Make traffic easier to read without hiding or altering what was sent and received.
4. **Every action from the keyboard.** The Marasi menu lists the actions and their shortcuts, and the researcher can rebind them.
5. **Nothing locked in.** Prefer standard formats, visible files and behaviour a researcher can script or change.

## Accessibility & Inclusion

A practical baseline, with no formal standard claimed:

- Readable contrast in both light and dark mode.
- Every action works from the keyboard, with visible focus.
- Layouts hold at every Text size, and at the phone's own text size on top of it. Text is sized in rem.
- Colour never carries meaning alone. Highlights, status and severity also need text, a shape or a position.

Known gap: the frontend has no `prefers-reduced-motion` handling. Whether the baseline should require it is undecided.
