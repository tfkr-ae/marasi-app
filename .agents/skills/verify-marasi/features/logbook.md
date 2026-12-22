# Findings and test cases

## Sub-features

- The page: dock outline (`+ Finding`, `+ Test case`, the All · In progress · Done toggle, Group by), the toolbar (search, kind toggles, Severity, Category and Tags menus, Export) and the summary
- The record view: the chip row (readiness, CVSS, test case or category), the text tabs with click to edit, inline fixes with their leave prompt, linked records and Back through them, evidence (requests and artifacts) with Requests missing, Link and Expand in its tab row, the folding list, the full-screen evidence, and Messages for a streamed or WebSocket pair
- The finding and test case modal and its edit session: Save and close, Close without saving, the dirty prompt
- Export review, with Include test cases

The code map is `docs/agents/maps/logbook.md`.

## How to get to it (user POV)

Select the rail item titled `Logbook` or press `Command+7`.

- **Dock** (`.logbook-outline`): the header's count (`.dock-count`: the total, or `N of M` while filtered), `Expand all` / `Collapse all`, the `Search the outline` box (placeholder `Search the Logbook`; the same query as the toolbar's `#logbookSearch`; the strip's search button focuses it), `#logbookNewFinding`, `#logbookNewTestCase`, the status toggle (`.logbook-status`), and one button per record (`.logbook-outline button` with the title as text).
- **Toolbar** (`.logbook-toolbar`): `#logbookSearch`, `#logbookKind-findings`, `#logbookKind-testCases`, `#logbookSeverityButton`, `#logbookCategoryButton`, `#logbookTagsButton` (panels `#logbook<Name>Panel`), `#logbookClearFilters` (only while a filter is set) and `#logbookExport`.
- **Summary** (`.logbook-summary`): severity cards (`.logbook-severity-card`), a Test cases card, and one row per record in `.logbook-summary-findings button` and `.logbook-summary-test-cases button`.
- **Record view** (`.logbook-record`, in place of the summary): `#logbookBack`, `#logbookNext` (title `Next in progress (⌘])` with the status toggle on All, else `Next (⌘])`; the key is the live binding of `logbook.next-record`), `#logbookEdit`, `#logbookDelete`. The chip row is `.logbook-chips`: `.logbook-readiness` (`1/4 required`, its `title` `Missing: …`, or `Ready`, counting Linked requests too), a finding's CVSS chip `[data-fix-open=CVSSVector]` (`CVSS 9.1` and the vector, or `+ CVSS score`) and test case chip (`[data-open-test-case]` opens it, `[data-fix-open=TestCaseID]` is its pencil or `+ Test case`), a test case's `[data-fix-open=Category]`. A chip's fix opens under the row in `.logbook-chip-fix`. There is no checklist. The text sits in tabs (`.logbook-texts`, `[data-text-tab=<key>]`, `role=tab` with `aria-selected`): a finding's `WriteUp` and `TreatmentPlan` (Writeup | Treatment plan), a test case's `Note`, `Description` and `Findings`; a tab whose required item is missing carries `[data-missing]` and a warning icon. Each panel is `[data-text-panel=<key>]` (also `[data-item=<key>]`); all of them share one grid cell, the others `invisible`, so the evidence below stays put when the tab changes (prove it with a `hover` on `.logbook-evidence-link` per tab: its `y` in `-steps.json` must not change). Rendered text is `[data-text=<key>]` (title `Click to edit the writeup`), cut at 14rem with `.logbook-text-fade` and `.logbook-text-more` (`Show all`, then `Show less`). A click on it opens its fix in place of the text, the field as tall as the text; a drag that selects text doesn't. Missing text is a dashed `.logbook-text-empty` (`No writeup yet`) with Add (`[data-fix-open=<key>]`). A test case's Description is read-only (`No description`, no Add; Edit changes it). Its Findings tab holds `.logbook-linked`: each finding folds open (`button[aria-expanded]`) and has `Open` (`button[title='Open <title>']`), which Back returns from. An inline fix on a text brings its tab forward; a record opened on an item (a new record's first missing one, or an export gap) shows its tab, chip or Link with the fix open. The open fix is `.logbook-fix[data-fix=<item>]` (`WriteUp`, `CVSSVector`, `TreatmentPlan`, `Requests`, `Note`, `Category`, `TestCaseID`) with `[data-fix-save]` and `[data-fix-cancel]`; the requests fix opens as a floating popover (`.logbook-evidence-fix`) inside `.logbook-evidence` right below the tab row (without moving the evidence or closing an open chip/text fix above it, and staying in full screen when opened there) and searches with `[data-fix-search]`. The leave prompt is `[data-leave-prompt]`. Back (`#logbookBack`, title `Back (Esc)` after following a link, else `Back to the list (Esc)`) and Esc return through the links followed, then to the list. Evidence (`.logbook-evidence`): its tab row has Requests and Artifacts, then `.logbook-requests-missing` (`Requests missing`, a finding with none), `.logbook-evidence-link` (`Link`, also `[data-fix-open=Requests]`; stays visible with `aria-expanded` while open) and `.logbook-evidence-expand` (`Expand`, aria-label `Expand evidence`, then `Collapse` / `Collapse evidence`). Full screen is `.logbook-evidence-expanded` (a fixed layer with the evidence box inset in it, over `.logbook-evidence-backdrop`). On a phone the box is a swipe-down sheet (`.logbook-evidence-sheet`, with `.logbook-evidence-handle` above the tabs), which the server build never shows (it reports a desktop OS): check it on the iOS simulator, swiping down from the handle (closes past 110 px or on a flick, springs back on a short slow drag, the backdrop fading meanwhile), sideways on the panes (pages them), and down inside an editor's text (no close). On a phone the record has no chip row or text tabs: it shows three tabs under its header (`.logbook-phone-tabs`, `[data-phone-tab=text|evidence|details]`, `role=tab` with `aria-selected`): `Writeup` (a test case's `Note`), `Evidence N` and `Details`, with `.logbook-details-dot` while a required item is missing. The server build never shows them either: check them on the iOS simulator. A horizontal swipe pages the tabs (`.logbook-phone-pager`); on the Evidence tab a swipe over the pair pages Request → Response → Note first and moves to Details only leftward from Note, to Writeup only rightward from Request; a swipe on the stepper (`.logbook-stepper`) still steps requests. Writeup shows each text in full (no `.logbook-text-more`), a tap starting its fix. Details (`.logbook-details`) lists Required, CVSS score (`[data-fix-open=CVSSVector]`) or Category, and Requests (`[data-details-requests]`, `N linked`, which shows the Evidence tab), then the test case (header `Change` or `Link`, `[data-fix-open=TestCaseID]`, which opens the picker in `.logbook-chip-fix`) or the findings, each a fold (`.logbook-linked-fold`, `button[aria-expanded]`) that opens to the full title, its texts, `Done` or `In progress`, and `Open`. Starting a fix shows its tab; ⌘⇧] / ⌘⇧[ and ⌘N show Evidence. The list `.logbook-evidence-list` (`.logbook-requests` or `.logbook-artifacts`) sits beside `.logbook-pair`, which has no `.logbook-pair-expand` in the record view; only the edit modal's pair has it, opening `.logbook-pair-expanded`. The list opens folded (`.logbook-evidence-list.folded`): a request row shows only `#number` and status, an Artifact only its icon, so pick a row by its tooltip (`.logbook-requests button[title*='/profile']`, `METHOD host/path → status`; an Artifact's is `filename (size)`). `.logbook-evidence-fold` (`Widen the list`, then `Fold the list`) widens it to full rows and folds it again; each record opens folded.
- **Modal**: `[data-record-modal=finding]` or `[data-record-modal=testCase]`, header `New finding` or `Edit finding`, title input `input[placeholder='Finding title']` (or `'Test case title'`), test case category `input[data-field=Category]`, text areas `#logbook-WriteUp`, `#logbook-TreatmentPlan`, `#logbook-Note`. `[data-unsaved-mark]` shows while dirty. The footer has `Close without saving` and `Save and close`; the dirty prompt is `[data-close-prompt]` (`Keep editing`, `Discard`, `Save and close`).
- **Export**: `.logbook-export`, totals `#exportTotals` (`2 findings · 1 test case · …`, or `no test cases`), the review `.logbook-report-review`, the switch `Include test cases`, `#exportReport`.

Shortcuts: every menu shortcut for this feature is a catalog action in context `logbook` in `frontend/src/lib/keybindings/catalog.js`; the Marasi menu (`⌘K`) on the page lists them with their current keys. Next Record is `⌘]` (`cmd+]`), Previous Record `⌘[`; `⌘⇧]` / `⌘⇧[` step the open record's linked requests (the picked row is `.logbook-requests button[aria-current=true]`) and `⌘N` toggles the pair's note (a visible `.logbook-pair-note`; waits only see visible elements, so wait for its absence with `waitNoSelector`, not `.hidden`). On Linux Chrome keeps `Ctrl+N` (a new window), so `⌘N` never reaches the page: the recipes run `Toggle Note` from the Marasi menu. Esc (Back) is handled by the page, not the menu.

## Driving it with Chrome CDP

Run `scripts/drive.sh logbook` for route proof; it waits for `In progress`, which the dock's status toggle always paints.

A fresh scratchpad has no records and no traffic. Send a few requests through the proxy first (see `ledger/capture-and-query.md`; the recipes below link `/profile`, whose JSON body holds `admin`). Use a unique marker per run (`LB09L` in light, `LB09D` in dark) and change the waits that count records (`1 test case`) to match the project. Run the recipes in this order; each leaves the page as the next one expects. Check light and dark mode: switch with `{"key":"cmd+alt+shift+t"},{"waitSelector":"html.dark"}`.

**Modal: dirty prompt, Discard, Save and close.** X, Esc and a click on the backdrop each ask; Esc on the prompt keeps editing; Discard leaves nothing; Save and close creates the record.

```json
{"name":"modal","steps":[
 {"click":"#logbookNewFinding"},{"waitSelector":"[data-record-modal=finding]"},{"waitText":"New finding"},
 {"click":"input[placeholder='Finding title']"},{"insert":"<marker> IDOR on profile"},{"waitSelector":"[data-unsaved-mark]"},
 {"click":"[aria-label=Close]","within":"[data-record-modal]"},{"waitSelector":"[data-close-prompt]"},
 {"key":"escape"},{"waitNoSelector":"[data-close-prompt]"},{"waitSelector":"[data-unsaved-mark]"},
 {"click":"#logbook-WriteUp"},{"key":"escape"},{"waitSelector":"[data-close-prompt]"},{"text":"Keep editing"},{"waitNoSelector":"[data-close-prompt]"},
 {"click":".modal-backdrop","edge":"top"},{"waitSelector":"[data-close-prompt]"},
 {"text":"Discard"},{"waitNoSelector":"[data-record-modal]"},{"waitNoText":"<marker> IDOR on profile","within":".logbook-summary"},
 {"click":"#logbookNewFinding"},{"waitSelector":"[data-record-modal=finding]"},
 {"click":"input[placeholder='Finding title']"},{"insert":"<marker> IDOR on profile"},
 {"text":"Save and close"},{"waitNoSelector":"[data-record-modal]"},{"waitText":"Finding created"},{"waitText":"<marker> IDOR on profile","within":".logbook-summary"}]}
```

**Close without saving** leaves the record as it was:

```json
{"name":"edit-close-without-saving","steps":[
 {"click":".logbook-summary-findings button","hasText":"<marker> IDOR on profile"},{"waitSelector":".logbook-record"},
 {"click":"#logbookEdit"},{"waitText":"Edit finding"},
 {"click":"input[placeholder='Finding title']"},{"key":"cmd+a"},{"insert":"<marker> renamed"},{"waitSelector":"[data-unsaved-mark]"},
 {"text":"Close without saving"},{"waitNoSelector":"[data-record-modal]"},
 {"waitText":"<marker> IDOR on profile","within":".logbook-record"},{"waitNoText":"<marker> renamed"}]}
```

**Chips, text tabs and inline fixes, with the leave prompt.** The record opened on its first missing item, the writeup's fix open in its tab. Back with unsaved input asks; Esc keeps editing; Discard drops the input. Cancel leaves the dashed placeholder, whose Add opens the fix again. Each Save opens the next missing item; the last one makes the record Done with a toast. A CVSS fix sets the severity from the score (Critical for the vector below). Then a click on the writeup's text edits it in place.

```json
{"name":"inline-fix","steps":[
 {"waitSelector":"[data-text-panel=WriteUp] [data-fix=WriteUp]"},{"waitText":"0/4 required","within":".logbook-readiness"},
 {"waitSelector":"[data-text-tab=WriteUp][data-missing]"},
 {"click":"[data-fix=WriteUp] textarea"},{"insert":"<marker> steps to reproduce"},
 {"click":"#logbookBack"},{"waitSelector":"[data-leave-prompt]"},
 {"key":"escape"},{"waitNoSelector":"[data-leave-prompt]"},{"waitSelector":".logbook-record"},
 {"click":"#logbookBack"},{"waitSelector":"[data-leave-prompt]"},
 {"text":"Discard","within":"[data-leave-prompt]"},{"waitNoSelector":".logbook-record"},{"waitSelector":".logbook-summary"},
 {"click":".logbook-summary-findings button","hasText":"<marker> IDOR on profile"},{"waitSelector":"[data-fix=WriteUp]"},
 {"waitNoText":"<marker> steps to reproduce"},
 {"click":"[data-fix-cancel]"},{"waitText":"No writeup yet","within":"[data-text-panel=WriteUp]"},
 {"click":"[data-text-panel=WriteUp] [data-fix-open=WriteUp]"},
 {"click":"[data-fix=WriteUp] textarea"},{"insert":"<marker> steps to reproduce"},{"key":"cmd+enter"},
 {"waitSelector":".logbook-chip-fix [data-fix=CVSSVector]"},{"waitText":"1/4 required","within":".logbook-readiness"},
 {"waitText":"CVSS score","within":".logbook-chips"},{"waitNoSelector":"[data-text-tab=WriteUp][data-missing]"},
 {"click":"[data-fix=CVSSVector] [role=group][aria-label=Integrity] button","hasText":"None"},
 {"click":"[data-fix-save]"},{"waitSelector":"[data-text-tab=TreatmentPlan][aria-selected=true]"},{"waitSelector":"[data-text-panel=TreatmentPlan] [data-fix=TreatmentPlan]"},{"waitText":"2/4 required","within":".logbook-readiness"},
 {"waitText":"9.1","within":"[data-fix-open=CVSSVector]"},
 {"click":"[data-fix=TreatmentPlan] textarea"},{"insert":"<marker> check ownership"},{"key":"cmd+enter"},
 {"waitSelector":".logbook-evidence-fix[data-fix=Requests]"},{"waitText":"3/4 required","within":".logbook-readiness"},
 {"click":"[data-fix-search]"},{"insert":"profile"},{"click":"[data-fix=Requests] button","hasText":"/profile"},
 {"waitText":"new","within":"[data-fix=Requests]"},{"click":"[data-fix-save]"},
 {"waitText":"Ready","within":".logbook-readiness"},{"waitText":"Finding done"},
 {"click":"[data-fix-open=CVSSVector]"},{"waitSelector":".logbook-chip-fix [data-testid=cvss-calculator]"},
 {"click":"[data-fix-cancel]"},{"waitNoSelector":".logbook-chip-fix"},
 {"click":"[data-text-tab=WriteUp]"},{"click":"[data-text=WriteUp]"},{"waitSelector":"[data-text-panel=WriteUp] [data-fix=WriteUp] textarea"},
 {"key":"cmd+a"},{"insert":"<marker> steps to reproduce, edited"},{"key":"cmd+enter"},
 {"waitText":"<marker> steps to reproduce, edited","within":"[data-text=WriteUp]"}]}
```

The CVSS fix opens under the chip row (`.logbook-chip-fix`), not in a tab; after Save the chip reads `CVSS 9.1` with the vector, and a click on it opens the picker again. The picker's own frame is the only box there.

**Text tabs: the cap, the evidence staying put, selection, and an export gap.** A new finding (`<marker> long writeup`) gets a 22-line writeup (`<long text>`: 22 lines joined by `\n`, each starting `<marker> step N:`). It is cut with a fade and Show all; the three hovers on Link must record the same `y` in `-steps.json` (the Writeup tab, the much shorter Treatment plan tab, and Writeup again). A drag that selects text opens no fix; a plain click does. An export gap on the treatment plan opens that tab with its fix. Proven 2026-12-02 in light and dark (Link at `y` 499.5 on every tab):

```json
{"name":"text-tabs","steps":[
 {"click":"#logbookNewFinding"},{"waitSelector":"[data-record-modal=finding]"},
 {"click":"input[placeholder='Finding title']"},{"insert":"<marker> long writeup"},
 {"text":"Save and close"},{"waitNoSelector":"[data-record-modal]"},
 {"click":".logbook-summary-findings button","hasText":"<marker> long writeup"},
 {"waitSelector":"[data-text-panel=WriteUp] .logbook-fix[data-fix=WriteUp]"},{"waitSelector":"[data-text-tab=TreatmentPlan][data-missing]"},
 {"click":"[data-fix=WriteUp] textarea"},{"insert":"<long text>"},{"key":"cmd+enter"},
 {"waitSelector":".logbook-chip-fix [data-fix=CVSSVector]"},{"click":"[data-fix-cancel]"},{"waitNoSelector":".logbook-chip-fix"},
 {"waitSelector":".logbook-text-fade"},{"text":"Show all","within":".logbook-texts"},{"waitNoSelector":".logbook-text-fade"},
 {"text":"Show less","within":".logbook-texts"},{"waitSelector":".logbook-text-fade"},
 {"hover":".logbook-evidence-link"},
 {"click":"[data-text-tab=TreatmentPlan]"},{"waitText":"No treatment plan yet","within":".logbook-texts"},
 {"hover":".logbook-evidence-link"},
 {"click":"[data-text-tab=WriteUp]"},{"waitText":"step 1:","within":"[data-text-panel=WriteUp]"},
 {"hover":".logbook-evidence-link"},
 {"drag":"[data-text=WriteUp]","to":"[data-text=WriteUp]","toEdge":"top"},{"waitNoSelector":"[data-text-panel=WriteUp] .logbook-fix"},
 {"click":"[data-text=WriteUp]"},{"waitSelector":"[data-text-panel=WriteUp] .logbook-fix[data-fix=WriteUp] textarea"},
 {"click":"[data-fix-cancel]"},{"key":"escape"},{"waitSelector":".logbook-summary"},
 {"click":"#logbookExport"},{"waitSelector":".logbook-export"},
 {"click":".logbook-export button[aria-expanded]","hasText":"Needs work"},
 {"click":".logbook-gap[data-item=TreatmentPlan]","hasText":"<marker> long writeup"},{"waitNoSelector":".logbook-export"},
 {"waitSelector":"[data-text-tab=TreatmentPlan][aria-selected=true]"},{"waitSelector":"[data-text-panel=TreatmentPlan] .logbook-fix[data-fix=TreatmentPlan]"},
 {"click":"[data-fix-cancel]"},{"key":"escape"},{"waitSelector":".logbook-summary"}]}
```

A test case's tabs (Note | Description | Findings, Description read-only with `No description` and no Add, a finding folded open in Findings, Open then Back) were proven the same day through its chip; `back-through-links` below opens the Findings tab.

**Link and full-screen evidence.** A finding with no linked requests says `Requests missing` in the evidence's tab row; `Link` opens the floating requests popover right below the tab row without shifting the evidence or closing an open fix above it. Expand puts the whole section full screen; the request keys, the note key and `Link` work there without collapsing full screen; Esc closes an open Link popover first, then collapses full screen without leaving the record, then goes Back. A press on the backdrop and Collapse also end it. Run it on a new finding (`<marker> linked`), with `/profile` and `/orders` in the traffic:

```json
{"name":"evidence-link-expand","steps":[
 {"click":"#logbookNewFinding"},{"waitSelector":"[data-record-modal=finding]"},
 {"click":"input[placeholder='Finding title']"},{"insert":"<marker> linked"},
 {"text":"Save and close"},{"waitNoSelector":"[data-record-modal]"},
 {"click":".logbook-summary-findings button","hasText":"<marker> linked"},{"waitSelector":"[data-fix=WriteUp]"},
 {"waitText":"Requests missing","within":".logbook-evidence"},
 {"hover":".logbook-evidence-link"},
 {"click":".logbook-evidence-link"},{"waitSelector":".logbook-evidence-fix[data-fix=Requests]"},{"waitSelector":"[data-fix=WriteUp]"},
 {"hover":".logbook-evidence-link"},
 {"click":"[data-fix-search]"},{"insert":"profile"},{"click":"[data-fix=Requests] button","hasText":"/profile"},
 {"click":"[data-fix-search]"},{"insert":"orders"},{"click":"[data-fix=Requests] button","hasText":"/orders"},
 {"click":"[data-fix-save]","within":".logbook-evidence-fix"},{"waitNoText":"Requests missing","within":".logbook-evidence"},{"waitText":"1/4 required","within":".logbook-readiness"},
 {"waitText":"admin","within":".logbook-pair"},{"waitNoSelector":".logbook-record .logbook-pair-expand"},
 {"click":".logbook-evidence-expand"},{"waitSelector":".logbook-evidence-expanded"},
 {"key":"cmd+shift+]"},{"waitText":"/orders","within":".logbook-evidence-expanded .logbook-pair"},
 {"key":"cmd+k"},{"waitSelector":"#commandmenu"},{"click":"#commandmenu"},{"key":"cmd+a"},{"insert":"Toggle Note"},{"click":"dialog[open] button","hasText":"Toggle Note"},{"waitSelector":".logbook-evidence-expanded .logbook-pair-note"},
 {"key":"cmd+k"},{"waitSelector":"#commandmenu"},{"click":"#commandmenu"},{"key":"cmd+a"},{"insert":"Toggle Note"},{"click":"dialog[open] button","hasText":"Toggle Note"},{"waitNoSelector":".logbook-evidence-expanded .logbook-pair-note"},
 {"key":"escape"},{"waitNoSelector":".logbook-evidence-expanded"},{"waitSelector":".logbook-record"},
 {"click":".logbook-evidence-expand"},{"waitSelector":".logbook-evidence-expanded"},
 {"click":".logbook-evidence-expanded","edge":"top"},{"waitNoSelector":".logbook-evidence-expanded"},{"waitSelector":".logbook-record"},
 {"click":".logbook-evidence-expand"},{"waitSelector":".logbook-evidence-expanded"},
 {"text":"Collapse evidence"},{"waitNoSelector":".logbook-evidence-expanded"},
 {"key":"cmd+shift+["},{"waitText":"/profile","within":".logbook-pair"},
 {"key":"escape"},{"waitNoSelector":".logbook-record"},{"waitSelector":".logbook-summary"}]}
```

Request and response sit side by side (`.logbook-pair` is `grid-cols-2`) at every desktop width, in place and full screen. A right-click in a linked pair's request or response editor opens the editor menu (`dialog.editor-selection-dialog`, see [ledger/drawer.md](ledger/drawer.md)): the selection's `Copy` and `Send to CyberChef`, the clicked header's `Hide <header>`, then the linked pair's own menu (`frontend/src/lib/logbook/pairMenu.js`): `Open messages` (streamed or WebSocket pairs), `Send to Launchpad`, `Copy` (`URL`, `As a cURL command`, `Request`, `Response`; these two and `Send to CyberChef` take the text its pane shows, prettified or not), `Copy browser view URL`, `Add to Drawing`, `Send to CyberChef`, `Finding` and `Test case`, headed `Request N`. Proven 2026-12-09 on a finding with `/probe-b` linked. The full-screen evidence is a fixed overlay over the page, so doctor counts a leftover one as residue and `reset.sh` closes it with Escape.

**Messages.** A linked streamed pair or WebSocket upgrade shows `Messages` (`.logbook-pair-messages`, title `Open messages`) in the pair's Response header; it opens the Messages modal as the Ledger does. From the full-screen evidence it collapses it first. The edit modal's evidence has no `Messages` (Skeleton would queue the Messages modal behind it). Proven with a finding made from a `/ws-lp` upgrade's launchpad entry (`Finding › New finding from this request`, see `launchpad/menus.md`) that carried `hello-lp-1`:

```json
{"name":"lb-messages","steps":[
 {"click":".logbook-summary-findings button","hasText":"WS finding 27"},{"waitSelector":".logbook-record"},
 {"click":".logbook-record .logbook-pair-messages"},{"waitText":"hello-lp-1"},{"waitText":"Close Connection"},{"key":"escape"},{"waitNoText":"hello-lp-1"},
 {"click":".logbook-evidence-expand"},{"waitSelector":".logbook-evidence-expanded"},
 {"click":".logbook-evidence-expanded .logbook-pair-messages"},{"waitNoSelector":".logbook-evidence-expanded"},{"waitText":"hello-lp-1"},{"key":"escape"},{"waitNoText":"hello-lp-1"},
 {"click":"#logbookEdit"},{"waitText":"Edit finding"},{"waitNoSelector":"[data-record-modal] .logbook-pair-messages"},
 {"text":"Close without saving"},{"waitNoSelector":"[data-record-modal]"},{"key":"escape"},{"waitSelector":".logbook-summary"}]}
```

**Group by and wrapping.** A Group by menu draws above the next section's header: the driver's hit test fails the click if it doesn't. The record's panes have the request's and response's Prettify and Wrap lines buttons, shared with the Ledger drawer ([ledger/drawer.md](ledger/drawer.md), "Per-side toggles"); a pair with a response line over 100,000 characters puts an amber dot (`.pane-wrap-suspended`) on that pane's Wrap lines only. The evidence list opens folded on the first linked pair (`/profile` here), so pick `/long` in it by its tooltip. Proven with a finding and a test case, and `/long` answering 150 KB of `word `:

```json
{"name":"group-by-and-wrap","steps":[
 {"click":"button[title=\"Group by\"]","nth":1},{"waitSelector":"[role=menu]"},
 {"click":"[role=menu] [role=menuitemradio]","hasText":"No grouping"},{"waitNoSelector":"[role=menu]"},
 {"click":".logbook-summary-findings button","hasText":"<marker>"},{"waitSelector":".logbook-record"},
 {"click":".logbook-evidence-link"},{"click":"[data-fix-search]"},{"insert":"long"},
 {"click":"[data-fix=Requests] button","hasText":"/long"},{"click":"[data-fix-save]","within":".logbook-evidence-fix"},
 {"click":".logbook-requests button[title*='/long']"},{"waitText":"Not wrapped","within":".logbook-pair"}]}
```

**The folded evidence list.** The record from the last recipe links `/profile` and `/long`. Its list opens folded; a folded row picks its pair, ⌘⇧[ steps back, the toggle widens the list to full rows (the pick stays) and folds it again, the Artifacts tab keeps the fold, and a record opened again starts folded even when it was left wide. A record with no Artifacts folds to an empty column (the preview says `No artifacts`), so an empty folded `.logbook-artifacts` is never visible; the folded Artifact tooltip is covered by `evidenceFold.test.js`. Proven 2026-12-02 with a finding linking `/profile` and `/long`:

```json
{"name":"evidence-fold","steps":[
 {"waitSelector":".logbook-evidence-list.folded"},{"waitSelector":".logbook-requests button[title*='/profile']"},
 {"waitNoText":"/profile","within":".logbook-evidence-list"},
 {"click":".logbook-requests button[title*='/profile']"},{"waitSelector":".logbook-requests button[aria-current=true][title*='/profile']"},{"waitText":"admin","within":".logbook-pair"},
 {"key":"cmd+shift+]"},{"waitSelector":".logbook-requests button[aria-current=true][title*='/long']"},
 {"key":"cmd+shift+["},{"waitSelector":".logbook-requests button[aria-current=true][title*='/profile']"},
 {"click":".logbook-evidence-fold"},{"waitNoSelector":".logbook-evidence-list.folded"},
 {"waitText":"/profile","within":".logbook-requests button[aria-current=true]"},{"waitText":"/long","within":".logbook-requests"},
 {"click":".logbook-requests button","hasText":"/long"},{"waitText":"Not wrapped","within":".logbook-pair"},
 {"click":".logbook-evidence-fold"},{"waitSelector":".logbook-evidence-list.folded"},{"waitSelector":".logbook-requests button[aria-current=true][title*='/long']"},
 {"click":"[role=tab]","hasText":"Artifacts"},{"waitText":"No artifacts","within":".logbook-evidence"},{"waitSelector":".logbook-evidence-list.folded"},
 {"click":".logbook-evidence-fold"},{"waitNoSelector":".logbook-evidence-list.folded"},
 {"key":"escape"},{"waitSelector":".logbook-summary"},
 {"click":".logbook-summary-findings button","hasText":"<marker>"},{"waitSelector":".logbook-evidence-list.folded"}]}
```

Then turn `Wrap lines` off in a Ledger drawer (`[aria-label="Wrap lines"]`) and reopen the record: neither pane has `.cm-lineWrapping` and `Not wrapped` is gone.

Before the next recipe, create a test case (`#logbookNewTestCase`, title `<marker> login test`, category `Authentication`) and a second finding (`<marker> XSS in search`) with Save and close.

**Toolbar staying put, filtering, ⌘] and Esc.** The hovers record each control's box in `-steps.json`: compare `x` and `width` across the three kinds. The menus and Export keep their boxes, and the one that doesn't apply is `disabled`. The search input narrows by the width of `#logbookClearFilters` once a filter is set; its left edge stays. Any filter change closes the open record.

```json
{"name":"toolbar-filter-next","steps":[
 {"hover":"#logbookSearch"},{"hover":"#logbookSeverityButton"},{"hover":"#logbookCategoryButton"},{"hover":"#logbookTagsButton"},{"hover":"#logbookExport"},
 {"click":"#logbookKind-findings"},{"waitNoText":"<marker> login test","within":".logbook-summary"},
 {"hover":"#logbookSearch"},{"hover":"#logbookSeverityButton"},{"hover":"#logbookCategoryButton"},{"hover":"#logbookTagsButton"},{"hover":"#logbookExport"},
 {"click":"#logbookKind-findings"},{"click":"#logbookKind-testCases"},{"waitNoText":"<marker> XSS in search","within":".logbook-summary"},
 {"hover":"#logbookSearch"},{"hover":"#logbookSeverityButton"},{"hover":"#logbookCategoryButton"},{"hover":"#logbookTagsButton"},{"hover":"#logbookExport"},
 {"click":"#logbookClearFilters"},{"waitText":"<marker> XSS in search","within":".logbook-summary"},
 {"click":".logbook-outline button","hasText":"<marker> XSS in search"},{"waitText":"<marker> XSS in search","within":".logbook-record"},
 {"key":"cmd+]"},{"waitText":"<marker> login test","within":".logbook-record"},
 {"key":"escape"},{"waitNoSelector":".logbook-record"},{"waitSelector":".logbook-summary"},
 {"click":".logbook-outline button","hasText":"<marker> XSS in search"},{"waitSelector":".logbook-record"},
 {"click":"#logbookSearch"},{"insert":"XSS"},{"waitNoSelector":".logbook-record"},{"waitNoText":"<marker> login test","within":".logbook-summary"},
 {"click":"#logbookClearFilters"},{"waitText":"<marker> login test","within":".logbook-summary"}]}
```

Next Record (⌘]) follows the outline's order (findings by severity then title, then test cases) and skips Done records while the status toggle is on All. With records from an earlier run, it lands on the next In progress record in that order, so wait for that title.

**Test case chip and Back through linked records.** Link both findings to the test case through the `+ Test case` chip (its picker opens under the chips, its search with no focus ring), then follow IDOR → its test case (the chip's title) → XSS. Back and Esc return in reverse order, then to the list; Next or opening from the outline would start the trail over.

```json
{"name":"back-through-links","steps":[
 {"click":".logbook-outline button","hasText":"<marker> IDOR on profile"},{"waitSelector":".logbook-record"},
 {"waitText":"Test case","within":"[data-fix-open=TestCaseID]"},{"waitNoSelector":".logbook-linked"},
 {"click":"[data-fix-open=TestCaseID]"},{"waitSelector":".logbook-chip-fix [data-fix=TestCaseID]"},
 {"click":"input[placeholder='Link a test case']"},{"insert":"login"},
 {"click":"[data-field=TestCaseID] button","hasText":"<marker> login test"},{"click":"[data-fix-save]"},
 {"waitText":"<marker> login test","within":"[data-open-test-case]"},
 {"click":".logbook-outline button","hasText":"<marker> XSS in search"},{"waitText":"<marker> XSS in search","within":".logbook-record-head"},
 {"click":"[data-fix-open=TestCaseID]"},{"click":"input[placeholder='Link a test case']"},{"insert":"login"},
 {"click":"[data-field=TestCaseID] button","hasText":"<marker> login test"},{"click":"[data-fix-save]"},
 {"waitText":"<marker> login test","within":"[data-open-test-case]"},
 {"click":".logbook-outline button","hasText":"<marker> IDOR on profile"},{"waitText":"<marker> IDOR on profile","within":".logbook-record-head"},
 {"waitSelector":"#logbookBack[title='Back to the list (Esc)']"},
 {"click":"[data-open-test-case]"},{"waitText":"<marker> login test","within":".logbook-record-head"},
 {"waitText":"Category","within":".logbook-chips"},
 {"waitSelector":"#logbookBack[title='Back (Esc)']"},
 {"click":"[data-text-tab=Findings]"},
 {"click":".logbook-linked button[title='Open <marker> XSS in search']"},{"waitText":"<marker> XSS in search","within":".logbook-record-head"},
 {"click":"#logbookBack"},{"waitText":"<marker> login test","within":".logbook-record-head"},
 {"key":"escape"},{"waitText":"<marker> IDOR on profile","within":".logbook-record-head"},
 {"click":"#logbookBack"},{"waitNoSelector":".logbook-record"},{"waitSelector":".logbook-summary"}]}
```

**Export with Include test cases off.** The review drops the test cases; the choice is kept in `reportMetadata`, so the recipe turns it back on.

```json
{"name":"export-test-cases-off","steps":[
 {"click":"#logbookExport"},{"waitSelector":".logbook-export"},{"waitText":"1 test case","within":"#exportTotals"},
 {"waitText":"<marker> login test","within":".logbook-report-review"},
 {"text":"Include test cases","within":".logbook-export"},{"waitText":"no test cases","within":"#exportTotals"},
 {"waitNoText":"<marker> login test","within":".logbook-report-review"},
 {"click":"[aria-label=Close]","within":".logbook-export"},{"waitNoSelector":".logbook-export"},
 {"click":"#logbookExport"},{"waitText":"no test cases","within":"#exportTotals"},
 {"text":"Include test cases","within":".logbook-export"},{"waitText":"1 test case","within":"#exportTotals"},
 {"key":"escape"},{"waitNoSelector":".logbook-export"}]}
```

Then check the project: `sqlite3 -readonly <project> "select title, severity, cvss_score from findings; select title, category from test_cases"`. Each marker has one IDOR finding (Critical, 9.1; Discard left nothing), with its original title.

## Gotchas

- Export report and artifact downloads render or read on the service, then hand the bytes to `SaveFileAs`, whose native Save dialog the server build refuses (`file dialogs not available in server mode`, an error toast; [native.md](native.md)). Prove the service part in `logbook-<recipe>-network.json`: `POST /report` answers 200, and its body carries `assessor` (the OS user name) and the top-level `include_test_cases`. The body and file name are covered by `logbookApi.test.js`, the dialog and write by `app_save_file_test.go`.
- The Logbook reads findings and test cases only on load, Edit (that one record) and a reconnect's resync: it doesn't follow `finding.*` or `test-case.*` events, so a change made through the service from outside shows after the next resync or Edit.
- A click outside a modal needs `"edge":"top"` on `.modal-backdrop`: the modal covers the backdrop's centre. The same goes for `.logbook-evidence-expanded` and the edit modal's `.logbook-pair-expanded`.
- Escape on a dirty record modal only toggles its prompt. `reset.sh` answers `Discard` on `[data-close-prompt]`.
- The Marasi menu's search matches a page action's keywords, not its label: `next` finds Next Record, `export` finds nothing.
- Severity in the modal is a segmented control, not a `<select>`. The CVSS picker is `[data-testid=cvss-calculator]`: pick with `{"click":"[role=group][aria-label=Integrity] button","hasText":"None"}`. Group labels render uppercase (`EXPLOITABILITY`). `Paste vector`, `Copy vector` and `Clear score` are titled icon buttons; a refused paste shows `Not a CVSS 3.1 vector`.
- Nothing is written until Save: a new finding exists only after `Save and close`, and an inline fix only after its Save.
