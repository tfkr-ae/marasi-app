# Marasi App

The desktop app for Marasi. It presents a project's traffic and the proxy's tools to a researcher. Terms Marasi itself defines, such as traffic, request/response pair, and query, keep Marasi's meaning here.

## Language

### Ledger

**Ledger**:
The app's table of the open project's traffic.
_Avoid_: history, HTTP history, proxy items

**Live view**:
The ledger with no query: every request/response pair, with new traffic appearing at the top as it is captured. Sorted any other way than newest first, new traffic waits as new matches instead, so rows never move under the researcher.
_Avoid_: unfiltered view, all items

**Pair number**:
A pair's number in its project, shown as `#` and in "Request N". Marasi assigns it at capture, in capture order, from 1. It never changes and is never reused, so deleted pairs leave gaps, and a pair keeps it under any query, sort, content-type exclusion or source exclusion. The live view lists pairs by pair number, newest first.
_Avoid_: index, row number, position

**Length**:
The size of a pair's response in bytes, as Marasi records it. A pair whose response has not arrived has no length.
_Avoid_: size, response size, content length

**Protocol**:
The HTTP version a pair used on one leg, as Marasi records it: `http/1.1` or `h2`. A pair has a client protocol (between the client and Marasi) and an origin protocol (between Marasi and the origin). They differ only when Marasi translated the pair, as for an HTTP/2 client and an HTTP/1.1-only origin. The Ledger's Proto column shows one protocol, or `h2→1.1` for a translated pair. An HTTP/2 message's raw text is Marasi's HTTP/2 text form: `GET /path HTTP/2` or `HTTP/2 200`, then pseudo-header fields such as `:authority` as field lines.
_Avoid_: HTTP version, transport

**Query**:
A text expression that narrows the ledger to the request/response pairs that match it, as Marasi defines it. The ledger's current query is not stored; a researcher keeps one by making it a saved query.
_Avoid_: search, search string, filter, FTS

**Saved query**:
A named query a researcher keeps for reuse and applies by choosing it. It belongs to one project, or to the app so every project offers it; some ship with the app.
_Avoid_: saved search, saved filter, bookmark

**Highlight**:
A number from 1 to 8 that a researcher puts on a request/response pair to mark it, as Marasi defines it. A pair has at most one highlight, and it stays with the pair in the project. The app shows each number as a colour, set for all projects, and a highlight label. A researcher can choose the ledger's pairs by highlight through the query.
_Avoid_: tag, mark, slot, colour filter

**Highlight label**:
The name that gives a highlight colour its meaning to the researcher, such as "IDOR candidate". It defaults to the colour's own name. A project can give a colour its own label, which wins over the app's. Renaming a label or changing its colour does not change which pairs carry that highlight.
_Avoid_: preset, tag name

**Sitemap**:
The project's traffic as a tree, first by origin and then by path segment, with a count of pairs, a count of server errors, and each node's scope status, as Marasi defines it. The ledger shows it beside the table; choosing a node narrows the query to that node and everything under it, and its context menu acts on the node's scope, query, and URL.
_Avoid_: site tree, target tree

**Selection**:
The pairs a researcher has picked in the ledger, or in an Armory run's traffic, for a context-menu action to apply to together, as Marasi defines it: either particular pairs, or every pair in the query results up to the newest one the researcher has seen, including pairs not scrolled into view. New matches are not in it until the researcher shows them.
_Avoid_: checked rows, marked rows, batch

**Drawer**:
A pane that shows one pair's request and response side by side: in the ledger, below the table; in the Armory, over the bottom of the workspace for a pair from the selected run's traffic.
_Avoid_: inspector, detail view

**Query results**:
The request/response pairs that match the ledger's current query, newest first.
_Avoid_: search results, filtered items

**New matches**:
Request/response pairs that match the current query but arrived or started matching after the query results were shown. They join the query results only when the researcher asks.
_Avoid_: updates, live results

**Content-type exclusion**:
The list of content types the ledger hides, in both the live view and query results, as Marasi defines it: each type exact or a whole major type such as `image/*`. A project follows the app's default list until the researcher changes the project's own list. A pair with no content type yet is never hidden by it.
_Avoid_: filter, content type filter

**Source**:
Where a request/response pair was sent from: an Armory run, a Launch from a launchpad, a Rig (or Workshop RequestBuilder), or none of these, for ordinary captured traffic. It never changes, so adding a captured pair to a launchpad doesn't make Launchpad its source, and a pair keeps Armory as its source after its run is deleted.
_Avoid_: origin (the server a pair went to), tool, type

**Source exclusion**:
The sources the ledger hides, in both the live view and query results. A project follows the app's default, which hides Armory and shows Launchpad and Rigs, until the researcher changes the project's own choice.
_Avoid_: filter, source filter, mark

**Column layout**:
Which of the ledger's columns show, in what order and how wide, set once for all projects; a desktop and a phone each keep their own. The ledger never scrolls sideways: when the shown columns don't fit, the lowest-ranked ones hide until there is room.
_Avoid_: view, table settings, column config

### Launchpad

**Launchpad**:
A named list of launchpad entries in a project, where a researcher edits a launchpad draft and launches it. Each Launch adds its pair as a new entry.
_Avoid_: folder, group (the tree's host, status, URL context and length groups are something else), repeater, tab

**Host group**:
A top-level group in the launchpad tree that gathers launchpads sharing the same primary host — the lowercased `host[:port]` most of a launchpad's entries hit, tie-broken by newest entry. Empty launchpads sit under `No host`; when launchpads in a host group also hit other hosts, the group heading notes `+ N more`, multi-host launchpad rows show a globe indicator, hidden earlier-entry windows note their extra hosts, and entries hitting another host carry a compact host chip.
_Avoid_: host folder, origin group

**URL context**:
A launchpad's entries arranged inside that launchpad as a compact path tree using Sitemap segment normalization (`{int}`, `{uuid}`, `{hash}`), collapsing single-child chains and omitting the host unless the launchpad's own entries hit multiple hosts.
_Avoid_: context on its own, path folder, route group

**Launchpad entry**:
An ordinary request/response pair linked to a launchpad rather than copied. A launchpad's entries are a flat list in the launchpad's entry order.
_Avoid_: member, tab, request when referring to the linked pair, original

**Entry name**:
What a launchpad entry is called in its launchpad. It starts as the pair's path with its query, belongs to the entry rather than the pair, and stays with the entry when it moves. An entry with no name is shown by its path.
_Avoid_: title, label, URL

**Entry order**:
The order of a launchpad's entries, which only the researcher changes. Every entry a launchpad gains, by a Launch or a link, goes last; existing entries keep their capture order until the researcher reorders them.
_Avoid_: position, index, sort, timeline

**Entry selection**:
The launchpad entries a researcher has picked in one launchpad, to move or remove together. It never spans two launchpads, and it is separate from the ledger's selection.
_Avoid_: selection, checked entries

**Move**:
Taking launchpad entries out of one launchpad and putting them into another at a chosen place, or into a new place in the same launchpad. A moved pair is never left in both, so a move into a launchpad that already holds one of the pairs is refused. An entry whose Launch is still pending cannot move to another launchpad.
_Avoid_: copy, transfer, relink

**Launchpad draft**:
The working request of a launchpad, held only in memory, seeded from one launchpad entry and sent by Launch. It is dirty when its text differs from the request of the entry it was seeded from, line endings aside, or when it was edited in Raw or Hex and its bytes differ. It is lost when the project closes. When that entry moves to another launchpad, the draft moves with it. It is written and sent as HTTP, or as Raw or Hex (a raw launch), three views of the same draft; bytes that text can't hold show only in Hex. It also holds its send settings: that view, over HTTPS or not, the launch target, SNI, the launch connection it uses and, for a raw launch, the ALPN list and the read time. They go wherever the draft goes, and changing them never makes it dirty. While Advanced is on, a draft seeded from an entry takes the ones that entry was sent with. Marasi asks for confirmation only before something discards a dirty draft, such as seeding over it, removing its entry, deleting its launchpad, or switching the project or quitting. A clean draft is replaced without asking, and Cancel changes nothing. Switching the project or quitting asks once for all dirty drafts.
_Avoid_: edit, buffer, saved request

**Launch target**:
The host and port a launch connects to, with or without TLS and with an optional SNI, given apart from the request's `Host`. Without one, a launch goes to the request's `Host` or `:authority`.
_Avoid_: override host, custom host, endpoint
_Note_: The button that shows the target's controls is labelled "Advanced", which names only the button and what it shows.

**Raw launch**:
A launch that sends the draft's exact bytes straight to its launch target. Marasi doesn't parse or correct them, and rigs and Checkpoint don't see them. The request bar's **Raw** and **Hex** send one, and **HTTP** an ordinary launch.
_Avoid_: advanced launch, raw mode, unparsed launch
_Note_: The Raw of the response's Raw | Render is something else: the response as text.

**Launch connection**:
One open socket to an origin, kept by Marasi for the open project, that carries launches from any launchpad one after another. It has a target, TLS, SNI and ALPN of its own, settled when it opens. Without one, each launch opens a new connection. One that closes stays in the app's list with its reason until it is removed or reconnected, and a launchpad on it can't launch until then or until it leaves it. Nothing reconnects by itself.
_Avoid_: persistent socket, session, connection pool
_Note_: A **Connection** in the rail is something else: a Marasi service the app is connected to.

### Armory

**Armory**:
The app's page for Armory templates, Armory runs, and run traffic, as Marasi defines it.
_Avoid_: Intruder, fuzzer

**Armory template**:
A reusable raw HTTP request with payload positions, stored in the open project, as Marasi defines it.
_Avoid_: Intruder template, payload template, request snippet

**Payload position**:
A marked slot in an Armory template, numbered from 0 in template order, that an Armory run fills from a wordlist.
_Avoid_: insertion point, fuzz point, placeholder

**Attack type**:
The strategy that maps wordlists onto payload positions for an Armory run: `harpoon`, `broadside`, `tandem`, or `maelstrom`, as Marasi defines it. `harpoon` tests one position at a time using either one shared wordlist or one wordlist per position; `broadside` applies one shared wordlist to every position at once; `tandem` and `maelstrom` pair one wordlist per position.
_Avoid_: sniper, battering ram, pitchfork, cluster bomb

**Armory run**:
An execution of an Armory template snapshot with a fixed attack type, wordlists, and concurrency limit, stored in the open project, as Marasi defines it.
_Avoid_: job, campaign, attack when referring to the stored record

### Checkpoint

**Checkpoint item**:
A request, response, WebSocket message, stream message or trailer block that Checkpoint holds, as Marasi defines it. A streamed pair's head is held as an ordinary request or response. The app lists every held item in hold order, oldest first, and the researcher can forward or drop any of them in any order.
_Avoid_: intercepted item, intercept, queue item, paused request
_Note_: The UI copy says "Intercepted" by design, and the time an item was held is named `InterceptedAt`; elsewhere, say Checkpoint item.

**Hold**:
What Checkpoint does to an item until the researcher forwards it, the researcher drops it, or its client leaves. A held item is "held", not "intercepted".
_Avoid_: intercept, pause, catch
_Note_: The UI copy keeps "intercepted" and "Intercept" by design ("Nothing intercepted", "Forward + intercept response"), as does `InterceptedAt`; elsewhere, say hold.

**Intercept all**:
The switch that makes Checkpoint hold every request and response, whatever its rules say. The name is the UI's, kept by design.
_Avoid_: hold all, intercept mode

**Forward**:
Releasing a held item to continue on its way, with any edits the researcher made to it.
_Avoid_: send, release, continue, accept

**Drop**:
Ending a held item so it never reaches its destination. Marasi drops an item itself when its client leaves.
_Avoid_: discard, cancel, block, reject

### Compass

**Compass**:
The app's view of the open project's scope, and of this machine's global scope rules. It is not a rig and has no Lua. Scope, scope rule, global scope rule, default policy, out of scope and scope check keep Marasi's meaning here.
_Avoid_: compass extension, scope tester, Compass as a synonym for scope

**Scope status**:
Whether a stored request/response pair or sitemap node is in scope under the live scope, as Marasi defines it. It is worked out on demand rather than stamped at capture, so changing a rule updates the status of existing pairs and sitemap nodes.
_Avoid_: capture-time scope, in-scope flag

### Streams

**Streamed pair**:
A request/response pair whose body, in one or both directions, Marasi carries as stream messages as they arrive, as Marasi defines it. It is still a pair, with its own row in the Ledger; its stored body is empty and its stream messages hold the content.
_Avoid_: stream, gRPC call, streaming request

**Stream message**:
One unit of a streamed pair's body in one direction: a gRPC, gRPC-Web or Connect envelope, a server-sent event, or an NDJSON line, as Marasi defines it.
_Avoid_: message on its own, frame, chunk, event, WebSocket message

**Message framing**:
How a direction of a streamed pair is cut into stream messages: `grpc`, `grpc-web`, `connect`, `sse` or `ndjson`, as Marasi defines it.
_Avoid_: codec, protocol, content type

**Trailer block**:
The trailers that end one direction of a streamed pair, such as `grpc-status`, which Checkpoint can hold and the researcher can edit as `name: value` lines.
_Avoid_: trailers item, footer

**Protobuf text form**:
A gRPC, gRPC-Web or Connect stream message's protobuf payload as protoscope-compatible text, as Marasi defines it; editing it and forwarding gives back exact bytes.
_Avoid_: protoscope text, prototext, decoded payload

**Protobuf schema**:
A named set of protobuf message and service definitions held by the open project, added from `.proto` files, a descriptor set, or a reflection fetch from an origin, as Marasi defines it. A gRPC, gRPC-Web or Connect pair whose method a schema defines reads by field name; one no schema defines shows the protobuf text form.
_Avoid_: proto, descriptor, proto file

### Message text

**Raw text**:
A request's, response's or message's text as Marasi captured or holds it, before the app changes how it looks.
_Avoid_: original, wire text, unformatted text

**Prettify**:
Lay out a body's raw text on indented lines, changing only the whitespace between its tokens and never a value, a key's order, a duplicate, an escape or a quote. Where the text is read-only it changes only what is shown, and the escapes of visible characters in JSON, XML and HTML read as those characters; where the text can be edited it is an edit, so the prettified text is what gets sent.
_Avoid_: beautify, format, pretty-print
_Note_: decoding a body (base64, a JWT, percent-encoding) is not prettifying.

### Logbook

**Artifact**:
A file attached to exactly one finding or test case, as Marasi defines it, such as a screenshot or a log. It is never owned by a retest and is removed with its record. It is evidence: the Logbook shows it beside the record's linked pairs, the record's Markdown fields can reference it inline, and the record's report includes it.
_Avoid_: artefact, attachment, upload, export

**Retest**:
A recorded remediation check on a finding, as Marasi defines it: a date and time it was tested, a verdict (`Fixed`, `Partial`, or `Vulnerable`), a note, and the request/response pairs linked to that check. A finding can have many retests, ordered oldest first by when they were tested; its latest retest gives the finding's current remediation status without affecting whether the finding is Ready. Test cases have no retests.
_Avoid_: verification, re-verification, remediation round, follow-up

### Rigging

**Rigging**:
The app's page for managing the open project's rigs and the instance's rig library.
_Avoid_: extensions page, plugins page

**Rig**:
A packaged add-on installed in a project, as Marasi defines it, distributed as a `.marasi-rig` archive.
_Avoid_: extension, plugin, script

**Rig interface**:
The screen a rig brings for Marasi App, shown on a page of its own and kept isolated from the app: it reaches the project only through what the app hands it, within the permissions the rig was granted. The app labels it Interface. A rig can have none.
_Avoid_: rig page (the Rigging page manages rigs), extension interface, web UI, plugin UI, panel

**Saved data**:
What a rig stores in a project: its documents and its settings. API keys are not part of it; they are saved on the instance's machine. Uninstall keeps the saved data unless the researcher deletes it, and a removed copy's saved data can be restored when the same rig is added again, or left alone to start fresh.
_Avoid_: kept data, stored data, leftovers

**Machine limit**:
A size or storage cap kept on the instance's machine and applied to every project opened there, such as the body threshold or how much a rig may save. Each has a default that Marasi sets, and a limit that is set can be reset to it. Marasi calls these machine settings.
_Avoid_: project limit, quota as the name for all of them

**Removed copy**:
A rig that was uninstalled from the project and still has saved data there. A project can hold several of the same rig, told apart by when they were removed.
_Avoid_: old version, uninstalled rig, backup

### Workshop

**Workshop**:
The app's page for writing ad-hoc Lua and authoring rigs, split into two modes: Bench and Rigs.
_Avoid_: extension studio, IDE, playground

**Bench**:
Workshop's ad-hoc Lua mode for running script snippets and attaching a bench hook to live traffic, with the option to promote a snippet into a rig.
_Avoid_: REPL, scratchpad (the Scratchpad is the service's default project), trials, console

**Snippet**:
A saved Lua script in Bench, either a script (run on demand) or a hook (attached to live traffic). Lives in the open project or in the instance's snippet library.
_Avoid_: bench script on its own when either kind is meant, draft, scratchpad

**Bench hook**:
The single active Lua hook attached from Bench to the open project's live proxy traffic. Unlike a rig, it is not packaged; it stays attached until detached, and re-attaches on project reopen only when locally trusted.
_Avoid_: temporary hook, live script, scratch hook, ad-hoc rig

### Excalidraw

**Drawing**:
A named Excalidraw Document stored in the open project, shared live across connected clients; its pasted images are stored as Document attachments rather than inside its body. A project can have many, and the researcher switches between them. Attaching a drawing to a finding or test case adds an Artifact of it there, and attaching it again replaces that Artifact, even across restarts. Deleting a drawing leaves its Artifacts unless the researcher asks to remove them.
_Avoid_: diagram, canvas, scene, board, tool document

**Card**:
A pair, finding or test case placed on a drawing. It shows its source's current details, in the app's own colours, and opens its source. The researcher owns its position and width, and arrows can connect to it. A card whose source is deleted stays on the drawing, marked deleted.
_Avoid_: element, snapshot, embed

**Part**:
Which of a pair's messages a pair card or a CyberChef input holds: its request, its response, or (on a card only) both. A new pair card holds the request; the researcher changes the part on the card, and can expand the card to show its parts' raw messages.
_Avoid_: side, direction, half

### CyberChef

**Recipe**:
A named CyberChef Document stored in the open project, shared live across connected clients: its operations and its inputs (with large inputs stored as Document attachments), plus each input's source when it has one. A project can have many, and the researcher switches between them. Its output is never kept, because CyberChef works it out again. Attaching a recipe to a finding or test case adds an Artifact with its input, operations and output, and attaching it again replaces that Artifact.
_Avoid_: bake, chef session, saved recipe (CyberChef's own, which the app does not use), tool document

**Source** (of an input):
The pair and part a CyberChef input came from by Insert or a row or entry menu's Send to CyberChef, and whether it holds only the body. Text sent to CyberChef from an editor, typed or pasted has none.
_Avoid_: origin, link
_Note_: a card's source is the pair, finding or test case it shows; an input's source also names the part.

**From bar**:
The bar over CyberChef's input that names the open input's source and swaps the input to the pair's request, response or body.
_Avoid_: pair bar

### Marasi menu keybindings

**Menu action**:
A Marasi-defined operation exposed through the Marasi menu, such as navigating to a page or focusing an editor. Its behavior and availability are not changed by rebinding its keys.
_Avoid_: editable action, user-defined command

**Menu context**:
A Marasi-defined page or interface state that determines which menu actions are available, such as Ledger with its drawer open or closed.
_Avoid_: keybinding mode

**Menu group**:
A Marasi-defined, named set of related menu actions that the Marasi menu shows as one entry, such as Go to or Copy. A researcher's keybinding profile does not change which group an action is in.
_Avoid_: submenu, category, section

**Menu letter**:
The single letter that, pressed with ⌥ (Alt on Windows and Linux) while the Marasi menu is open, opens a menu group. It is unique among the groups at one menu level and means nothing outside the open menu. No menu action may be bound to ⌥ + the letter of a group in its menu. Menu actions have no menu letters: each runs on its own bindings, with the menu open or closed, except that a binding without a modifier types into the menu's search.
_Avoid_: mnemonic, access key, hotkey

**Keybinding profile**:
A named collection of bindings and menu letters for Marasi menu actions that a researcher can select and customize. Factory defaults remain recoverable independently of those customizations.
_Avoid_: Vim mode, Chrome profile

### Home

**Home**:
The first page in the app rail: where a researcher sets up capture for the open project and sees what needs them.
_Avoid_: dashboard page, landing page

**Overview**:
Home's summary of the open project: what needs attention, and the project's figures, each leading to the page that lists what it counts.
_Avoid_: dashboard, stats

**Capture checklist**:
What Home shows in place of the figures until the project has its first pair: the listener on, a client connected through it, the first pair captured.
_Avoid_: onboarding, tour, wizard, getting started

**Service log**:
The running log of the connected Marasi service's own messages: its warnings, errors and rig output.
_Avoid_: log table, logs, proxy log; not to be confused with the Logbook

### Navigation

**App rail**:
The vertical navigation bar along the edge of the app (replaced by the bottom bar on narrow phones). Home stays pinned first, followed by the built-in pages in rail order, and the fixed utility trail (Connections, color scheme, Settings) at the bottom.
_Avoid_: sidebar, nav bar, dock

**Rail order**:
The app-wide sequence of the built-in pages below Home in the app rail. It sets their order in the rail, the Marasi menu's Go to group, and the narrow mobile bottom bar, and determines the default numbered shortcuts (`⌘1`–`⌘8` / `Ctrl+1`–`8`).
_Avoid_: tab order, sidebar order, menu order

### Updates

**Channel**:
The stream of builds an installed app follows: release or nightly. An app starts on the channel of the build that was installed, and a researcher can switch it. A development build has no channel.
_Avoid_: track, ring, stable, beta

**Release**:
A build of Marasi App from main, named by the date it was cut.
_Avoid_: main release, stable release

**Nightly**:
The latest daily build of Marasi App. Only one nightly exists at a time; each one replaces the last.
_Avoid_: beta, preview, snapshot

**Update**:
A build on the app's channel that is newer than the running one and replaces it once the researcher installs it. It is never an older build; going back to an older release is a reinstall.
_Avoid_: upgrade, patch; not to be confused with new matches or a service update

**Service update**:
A newer Marasi build on a connected service's channel that the service installs for itself and runs after a restart. It applies to the active connection, whether local or remote, and never replaces Marasi App.
_Avoid_: CLI update, app update, upgrade

**Carried CLI**:
The compressed copy of the Marasi CLI that a release or nightly desktop build carries for first-time setup and offline installation onto this machine. The app never runs it from inside the bundle.
_Avoid_: bundled CLI, embedded binary

### Connections

**Marasi CLI**:
The separate `marasi` program that runs service instances. The app uses the one on PATH, or one at a path the researcher sets. When it finds none, it installs the copy it carries, and it never runs that copy from inside the app.
_Avoid_: binary, backend, marasi executable

**Connection**:
A saved way to reach one service instance: a local connection, or a remote address with its password. Each connection window is attached through one connection at a time.
_Avoid_: instance (the service instance a connection reaches), server, backend, endpoint, session

**Connection window**:
A desktop window of the app attached through one connection. Each has its own pages, drafts and selection, and switching its connection changes only that window. Several windows can share a connection; they show the same project, because a service has one project open. iOS and Android have one window.
_Avoid_: tab, instance, session

**Local connection**:
A connection to a named service instance on this machine, which the app can start and stop through the Marasi CLI. "Local" is the one for the `default` instance.
_Avoid_: local server, local backend

**Owned run**:
A run of a local instance that the app started. Quitting acts only on owned runs, and a run stops being owned once its instance stops or someone else restarts it.
_Avoid_: owned instance, app's instance

### Projects

**Scratchpad**:
The project a service instance opens when it starts, kept in that instance's config directory on the service's host. A researcher works in it until they open another project.
_Avoid_: default project, temporary project

**Locked project**:
A project the app can't open because another Marasi, an app or a service instance, holds its project ownership as Marasi defines it. It stays locked until that Marasi closes it. Opening a locked project leaves the open project as it was; a locked scratchpad at startup leaves no project open.
_Avoid_: project lock (Marasi's file lock behind ownership), in use, busy (Marasi's project busy is work blocking a switch)

**Database upgrade**:
The one-time step that brings an older project's database up to the running build, which Marasi runs as it opens the project. The app shows it as the Upgrade step while opening.
_Avoid_: migration in what researchers see; not to be confused with an update

**Upstream proxy**:
A named proxy on the service's host that a project's traffic goes through on its way to the origin, as Marasi defines it. The list is shared by every project on that host; each project selects at most one, or none for a direct connection. A request the selected upstream proxy can't carry fails and is never sent direct.
_Avoid_: upstream on its own (it means the origin), proxy chain, outbound proxy
