// CodeMirror autocomplete source for Rig interface files (HTML, CSS, JS):
// - `window.marasi.*` / `marasi.*` SDK methods and namespaces (sdk/marasi.d.ts)
// - `.m-*` CSS utility classes and `--m-*` CSS variables (sdk/styles.css)
import { snippetCompletion } from "@codemirror/autocomplete";

/**
 * Every member of `window.marasi` (kept in sync with `sdk/marasi.d.ts` by
 * `workshopAutocomplete.test.js`).
 */
export const SDK_METHODS = {
  ready: { type: "method", args: "()", detail: "() -> Promise<void>", info: "Resolves once the app answers." },
  call: { type: "method", args: '("${1:route}", ${2:input})', detail: "(route, input?) -> Promise", info: "Calls a route in routes.lua." },
  on: { type: "method", args: '("${1:event}", (${2:payload}) => {\n  ${3}\n})', detail: "(event, cb) -> Unsubscribe", info: "Subscribes to marasi:emit events." },
  on_resync: { type: "method", args: "(() => {\n  ${1}\n})", detail: "(cb) -> Unsubscribe", info: "Called when events may have been missed." },
  log: { type: "method", args: '("${1:message}", "${2:info}")', detail: "(message, level?) -> Promise", info: "Writes to the rig's Logs tab." },
  store: { type: "method", args: '("${1:name}", ${2:initial}, { persist: ${3:true} })', detail: "(name, initial, opts?) -> Store", info: "Creates or returns a named store." },
  info: {
    type: "namespace",
    detail: "RigInfo",
    info: "Read-only metadata about this rig and the open project.",
    children: {
      rig_id: { type: "property", detail: "ID", info: "This rig's installation UUID." },
      package_id: { type: "property", detail: "string", info: "This rig's package ID (author/slug)." },
      rig_version: { type: "property", detail: "string", info: "This rig's semantic version." },
      api_level: { type: "property", detail: "number", info: "The connected Marasi service's rig API level." },
      development: { type: "property", detail: "boolean", info: "Whether this version was installed in development mode." },
      project_name: { type: "property", detail: "string", info: "The loaded project basename (without .marasi)." },
    },
  },
  settings: {
    type: "namespace",
    detail: "Settings",
    info: "Read-only access to manifest.json settings.",
    children: {
      get: { type: "method", args: '("${1:key}")', detail: "(key) -> Promise<value>", info: "Reads a declared setting value." },
      get_all: { type: "method", args: "()", detail: "() -> Promise<Record<string, value>>", info: "Reads all declared settings and their effective values." },
      on_change: { type: "method", args: "((settings) => {\n  ${1}\n})", detail: "(cb) -> Unsubscribe", info: "Runs when the researcher updates this rig's settings." },
    },
  },
  documents: {
    type: "namespace",
    detail: "Documents",
    info: "The rig's own stored documents.",
    children: {
      list: { type: "method", args: '("${1:kind}")', detail: "(kind?, opts?) -> Promise<DocumentPage>", info: "Lists this rig's documents." },
      get: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<Document>", info: "Gets a document by ID." },
      batch_get: { type: "method", args: "([${1:ids}])", detail: "(ids) -> Promise<Document[]>", info: "Gets up to 50 documents by ID." },
      create: { type: "method", args: '("${1:kind}", { name: "${2:name}", body: ${3:{}} })', detail: "(kind, opts) -> Promise<Document>", info: "Creates a new document." },
      update: { type: "method", args: '("${1:id}", { body: ${2:{}} })', detail: "(id, opts) -> Promise<Document>", info: "Updates a document." },
      rename: { type: "method", args: '("${1:id}", "${2:name}")', detail: "(id, name, opts?) -> Promise<Meta>", info: "Renames a document." },
      delete: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<{ id }>", info: "Deletes a document." },
      list_attachments: { type: "method", args: '("${1:doc_id}")', detail: "(doc_id) -> Promise<Attachment[]>", info: "Lists attachments on a document." },
      get_attachment: { type: "method", args: '("${1:doc_id}", "${2:att_id}")', detail: "(doc_id, att_id) -> Promise", info: "Gets an attachment and its Uint8Array data." },
      create_attachment: { type: "method", args: '("${1:doc_id}", { filename: "${2:file}", data: ${3:data} })', detail: "(doc_id, file) -> Promise<Attachment>", info: "Adds a binary attachment." },
      delete_attachment: { type: "method", args: '("${1:doc_id}", "${2:att_id}")', detail: "(doc_id, att_id) -> Promise", info: "Deletes an attachment." },
      on: { type: "method", args: '("${1:updated}", (${2:payload}) => {\n  ${3}\n})', detail: "(event, cb) -> Unsubscribe", info: "Subscribes to document events." },
    },
  },
  ui: {
    type: "namespace",
    detail: "UI",
    info: "Toasts, navigation, clipboard, file save, and theme.",
    children: {
      toast: { type: "method", args: '("${1:message}", "${2:neutral}")', detail: "(msg, kind?) -> Promise<void>", info: "Shows a toast in Marasi App." },
      open: { type: "method", args: '({ type: "${1:pair}", id: ${2:id} })', detail: "(target) -> Promise<void>", info: "Opens a pair, finding, test case, launchpad, or query. Needs ui:navigate." },
      copy: { type: "method", args: "(${1:text})", detail: "(text) -> Promise<void>", info: "Copies text straight after a user gesture." },
      save_file: { type: "method", args: '("${1:name}", ${2:data})', detail: "(name, data) -> Promise<boolean>", info: "Opens Save dialog straight after a user gesture." },
      open_file: { type: "method", args: '({ accept: ["${1:.json}"] })', detail: "(opts?) -> Promise<OpenedFile | null>", info: "Opens a native file picker straight after a user gesture." },
      confirm: { type: "method", args: '({ title: "${1:Confirm}", message: "${2:Are you sure?}" })', detail: "(opts) -> Promise<boolean>", info: "Shows a native confirmation modal prefixed with the rig's name." },
      pick_pairs: { type: "method", args: '({ multiple: ${1:false}, query: "${2}" })', detail: "(opts?) -> Promise<PairSummary[] | null>", info: "Opens Marasi App's native traffic pair picker (needs traffic:read)." },
      send_to_cyberchef: { type: "method", args: '(${1:data}, { name: "${2:Payload}" })', detail: "(data, opts?) -> Promise<void>", info: "Sends bytes or text into a new CyberChef recipe (needs ui:navigate)." },
      set_commands: { type: "method", args: '([{ id: "${1:run}", label: "${2:Run action}" }])', detail: "(commands) -> Promise<void>", info: "Registers page-scoped ⌘K commands for this rig page (max 32)." },
      on_command: { type: "method", args: "((id) => {\n  ${1}\n})", detail: "(cb) -> Unsubscribe", info: "Runs when the researcher picks a page-scoped ⌘K command." },
      on_back: { type: "method", args: "(() => {\n  ${1:return true;}\n})", detail: "(handler) -> Unsubscribe", info: "Intercepts mobile Back (Android Back) while visible." },
      on_focus: { type: "method", args: "((focus) => {\n  ${1}\n})", detail: "(cb) -> Unsubscribe", info: "Runs when an action or notification opens this interface with a focus value." },
      set_badge: { type: "method", args: '({ count: ${1:1}, tone: "${2:neutral}" })', detail: "(badge | null) -> Promise<void>", info: "Sets or clears this rig's rail tile badge." },
      prettify: { type: "method", args: '(${1:text}, { kind: "${2:http-response}" })', detail: "(text, opts?) -> Promise<{ text, changed }>", info: "Prettifies an HTTP message or code body off-thread." },
      icon: { type: "method", args: '("${1:sparkles}", { size: ${2:14} })', detail: "(name, opts?) -> SVGSVGElement", info: "Returns a curated Lucide SVG icon matching Marasi App's stroke width." },
      create_split: { type: "method", args: '(${1:container}, { direction: "${2:horizontal}", ratio: ${3:0.5} })', detail: "(el, config?) -> SplitHandle", info: "Creates a resizable horizontal or vertical split container." },
      create_dock: { type: "method", args: '(${1:container}, { label: "${2:Items}", side: "${3:left}" })', detail: "(el, config) -> DockHandle", info: "Creates a collapsible main-layout sidebar matching Marasi App's Dock." },
      create_pager: { type: "method", args: '(${1:container}, { panes: [{ id: "${2:a}", label: "${3:First}" }] })', detail: "(el, config) -> PagerHandle", info: "Creates a GPU-composited touch pager with tabs and dock/nested handoff." },
      show_menu: { type: "method", args: '([{ id: "${1:open}", label: "${2:Open}" }], { anchor: ${3:el} })', detail: "(items, opts?) -> Promise<string | null>", info: "Opens a clamped desktop context menu or a mobile bottom action sheet." },
      create_virtual_table: { type: "method", args: '(${1:container}, { columns: ${2:[]}, row_key: (row) => ${3:row.id} })', detail: "(el, config) -> VirtualTableHandle", info: "Mounts a DOM-pooled virtualized .m-table for thousands of rows." },
      create_editor: { type: "method", args: '(${1:container}, { value: ${2:""}, lang: "${3:http-response}", header: ${4:true} })', detail: "(el, config?) -> EditorHandle", info: 'Creates a CodeMirror 6 editor with optional native header bar (requires "editor": true in manifest.json).' },
      create_diff: { type: "method", args: '(${1:container}, { left: ${2:a}, right: ${3:b}, lang: "${4:http-response}" })', detail: "(el, config) -> DiffHandle", info: 'Creates a worker-backed side-by-side or unified diff viewer (requires "editor": true in manifest.json).' },
      create_pair_view: { type: "method", args: '(${1:container}, { command_strip: ${2:true}, left_rail: { label: "Details" } })', detail: "(el, config?) -> PairViewHandle", info: 'Creates a Ledger-style dual-rail HTTP pair view (requires "editor": true in manifest.json).' },
      theme: { type: "property", detail: "Theme", info: "Current { mode, text_scale, highlights, compact, mobile, editor_prefs }." },
      on_theme: { type: "method", args: "((theme) => {\n  ${1}\n})", detail: "(cb) -> Unsubscribe", info: "Runs when theme or text size changes." },
    },
  },
  traffic: {
    type: "namespace",
    detail: "Traffic",
    info: "Read/annotate project traffic (traffic:read / traffic:write).",
    children: {
      list: { type: "method", args: '({ query: "${1}", limit: ${2:50} })', detail: "(opts?) -> Promise<PairPage>", info: "Lists traffic pairs." },
      get: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<Pair>", info: "Gets a pair with raw request/response bytes." },
      count: { type: "method", args: '({ query: "${1}" })', detail: "(opts?) -> Promise<PairCount>", info: "Counts matching traffic pairs." },
      get_metadata: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<Metadata>", info: "Gets a pair's metadata." },
      get_note: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<string | null>", info: "Gets a pair's note." },
      highlight_labels: { type: "method", args: "()", detail: "() -> Promise<Record<number, string>>", info: "Gets the open project's highlight labels for 1..8." },
      set_highlight: { type: "method", args: '("${1:id}", ${2:1})', detail: "(id, 1..8 | null) -> Promise<void>", info: "Sets or clears a pair's highlight." },
      set_metadata: { type: "method", args: '("${1:id}", ${2:{}})', detail: "(id, metadata) -> Promise<void>", info: "Replaces a pair's metadata." },
      set_note: { type: "method", args: '("${1:id}", "${2:note}")', detail: "(id, note) -> Promise<void>", info: "Sets or clears a pair's note." },
      on: { type: "method", args: '("${1:request}", (${2:payload}) => {\n  ${3}\n})', detail: "(event, cb) -> Unsubscribe", info: "Subscribes to traffic events." },
    },
  },
  websocket: {
    type: "namespace",
    detail: "WebSocket",
    info: "Read stored WebSocket connections/messages and live events (traffic:read).",
    children: {
      list: { type: "method", args: "({ limit: ${1:50} })", detail: "(opts?) -> Promise<WebSocketConnectionPage>", info: "Lists stored WebSocket connections, newest first." },
      get: { type: "method", args: '("${1:connection_id}")', detail: "(connection_id) -> Promise<WebSocketConnection>", info: "Gets one stored WebSocket connection by ID." },
      get_by_request: { type: "method", args: '("${1:request_id}")', detail: "(request_id) -> Promise<WebSocketConnection>", info: "Gets the WebSocket connection opened by a traffic pair." },
      messages: { type: "method", args: '("${1:connection_id}", { limit: ${2:50} })', detail: "(connection_id, opts?) -> Promise<WebSocketMessagePage>", info: "Searches and lists stored messages of a WebSocket connection." },
      message: { type: "method", args: '("${1:connection_id}", "${2:message_id}")', detail: "(connection_id, message_id) -> Promise<WebSocketMessage>", info: "Gets one stored WebSocket message in full." },
      on: { type: "method", args: '("${1:message}", (${2:payload}) => {\n  ${3}\n})', detail: "(event, cb) -> Unsubscribe", info: "Subscribes to live WebSocket events (message, opened, closed)." },
    },
  },
  streams: {
    type: "namespace",
    detail: "Streams",
    info: "Read stored stream messages (gRPC, gRPC-Web, Connect, SSE, NDJSON) and live events (traffic:read).",
    children: {
      messages: { type: "method", args: '("${1:pair_id}", { limit: ${2:50} })', detail: "(pair_id, opts?) -> Promise<StreamMessagePage>", info: "Searches and lists stored stream messages of a streamed pair." },
      message: { type: "method", args: '("${1:pair_id}", "${2:message_id}")', detail: "(pair_id, message_id, opts?) -> Promise<StreamMessageWithText>", info: "Gets one stored stream message with its decoded text form." },
      on: { type: "method", args: '("${1:message}", (${2:payload}) => {\n  ${3}\n})', detail: "(event, cb) -> Unsubscribe", info: "Subscribes to live stream_message events." },
    },
  },
  logbook: {
    type: "namespace",
    detail: "Logbook",
    info: "Findings, retests, test cases, and artifacts (logbook:read / logbook:write).",
    children: {
      list_findings: { type: "method", args: "()", detail: "() -> Promise<Finding[]>", info: "Lists all findings." },
      get_finding: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<Finding>", info: "Gets a finding with items, artifacts, and retests." },
      create_finding: { type: "method", args: '({ title: "${1:title}", severity: "${2:Medium}" })', detail: "(fields) -> Promise<Finding>", info: "Creates a finding." },
      update_finding: { type: "method", args: '("${1:id}", { title: "${2:title}" })', detail: "(id, fields) -> Promise<Finding>", info: "Updates a finding." },
      delete_finding: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<void>", info: "Deletes a finding." },
      link_finding: { type: "method", args: '("${1:finding_id}", "${2:request_id}")', detail: "(finding_id, req_id) -> Promise", info: "Links a pair to a finding." },
      unlink_finding: { type: "method", args: '("${1:finding_id}", "${2:request_id}")', detail: "(finding_id, req_id) -> Promise", info: "Unlinks a pair from a finding." },
      create_finding_artifact: { type: "method", args: '("${1:finding_id}", { filename: "${2:file}", data: ${3:data} })', detail: "(finding_id, file) -> Promise<Artifact>", info: "Attaches an artifact to a finding." },
      list_finding_retests: { type: "method", args: '("${1:finding_id}")', detail: "(finding_id) -> Promise<FindingRetestDetail[]>", info: "Lists a finding's retests in chronological order." },
      get_finding_retest: { type: "method", args: '("${1:finding_id}", "${2:retest_id}")', detail: "(finding_id, retest_id) -> Promise<FindingRetestDetail>", info: "Gets a finding retest with its linked pairs." },
      create_finding_retest: { type: "method", args: '("${1:finding_id}", { status: "${2:Fixed}", note: "${3:note}" })', detail: "(finding_id, fields) -> Promise<FindingRetest>", info: "Creates a retest on a finding." },
      update_finding_retest: { type: "method", args: '("${1:finding_id}", "${2:retest_id}", { status: "${3:Fixed}" })', detail: "(finding_id, retest_id, fields) -> Promise<FindingRetest>", info: "Updates a finding retest." },
      delete_finding_retest: { type: "method", args: '("${1:finding_id}", "${2:retest_id}")', detail: "(finding_id, retest_id) -> Promise<void>", info: "Deletes a finding retest." },
      link_finding_retest: { type: "method", args: '("${1:finding_id}", "${2:retest_id}", "${3:request_id}")', detail: "(finding_id, retest_id, req_id) -> Promise", info: "Links a pair to a finding retest." },
      unlink_finding_retest: { type: "method", args: '("${1:finding_id}", "${2:retest_id}", "${3:request_id}")', detail: "(finding_id, retest_id, req_id) -> Promise", info: "Unlinks a pair from a finding retest." },
      list_test_cases: { type: "method", args: "()", detail: "() -> Promise<TestCase[]>", info: "Lists all test cases." },
      get_test_case: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<TestCase>", info: "Gets a test case with items and artifacts." },
      create_test_case: { type: "method", args: '({ title: "${1:title}" })', detail: "(fields) -> Promise<TestCase>", info: "Creates a test case." },
      update_test_case: { type: "method", args: '("${1:id}", { title: "${2:title}" })', detail: "(id, fields) -> Promise<TestCase>", info: "Updates a test case." },
      delete_test_case: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<void>", info: "Deletes a test case." },
      link_test_case: { type: "method", args: '("${1:test_case_id}", "${2:request_id}")', detail: "(tc_id, req_id) -> Promise", info: "Links a pair to a test case." },
      unlink_test_case: { type: "method", args: '("${1:test_case_id}", "${2:request_id}")', detail: "(tc_id, req_id) -> Promise", info: "Unlinks a pair from a test case." },
      create_test_case_artifact: { type: "method", args: '("${1:test_case_id}", { filename: "${2:file}", data: ${3:data} })', detail: "(tc_id, file) -> Promise<Artifact>", info: "Attaches an artifact to a test case." },
      get_artifact: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<Artifact & { data }>", info: "Gets an artifact and its bytes." },
      delete_artifact: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<void>", info: "Deletes an artifact." },
      on: { type: "method", args: '("${1:finding.created}", (${2:payload}) => {\n  ${3}\n})', detail: "(event, cb) -> Unsubscribe", info: "Subscribes to live Logbook events." },
    },
  },
  launchpad: {
    type: "namespace",
    detail: "Launchpad",
    info: "Launchpads and entries (launchpad:read / launchpad:write).",
    children: {
      list: { type: "method", args: "()", detail: "() -> Promise<LaunchpadListItem[]>", info: "Lists launchpads." },
      get: { type: "method", args: '("${1:id}")', detail: "(id, opts?) -> Promise<Launchpad>", info: "Gets a launchpad and its entries." },
      create: { type: "method", args: '("${1:name}")', detail: "(name, desc?) -> Promise<Summary>", info: "Creates a launchpad." },
      update: { type: "method", args: '("${1:id}", { name: "${2:name}" })', detail: "(id, fields) -> Promise<Summary>", info: "Updates a launchpad." },
      delete: { type: "method", args: '("${1:id}")', detail: "(id) -> Promise<void>", info: "Deletes a launchpad." },
      link: { type: "method", args: '("${1:launchpad_id}", "${2:request_id}")', detail: "(lp_id, req_id) -> Promise<void>", info: "Links a pair to a launchpad." },
      unlink: { type: "method", args: '("${1:launchpad_id}", "${2:request_id}")', detail: "(lp_id, req_id) -> Promise<void>", info: "Unlinks a pair from a launchpad." },
      rename_entry: { type: "method", args: '("${1:launchpad_id}", "${2:request_id}", "${3:name}")', detail: "(lp_id, req_id, name) -> Promise", info: "Renames a launchpad entry." },
      move_entries: { type: "method", args: '("${1:launchpad_id}", { request_ids: ["${2:id}"] })', detail: "(lp_id, opts) -> Promise<ID[]>", info: "Moves or reorders launchpad entries." },
      on: { type: "method", args: '("${1:created}", (${2:payload}) => {\n  ${3}\n})', detail: "(event, cb) -> Unsubscribe", info: "Subscribes to live Launchpad events." },
    },
  },
  scope: {
    type: "namespace",
    detail: "Scope",
    info: "Read project scope (scope:read).",
    children: {
      rules: { type: "method", args: "()", detail: "() -> Promise<ScopeRule[]>", info: "Lists scope rules." },
      check: { type: "method", args: '("${1:https://example.com}")', detail: "(url) -> Promise<[in_scope, rule_id]>", info: "Checks whether a URL is in scope." },
      default_policy: { type: "method", args: "()", detail: '() -> Promise<"in" | "out">', info: "Returns the default policy." },
      enabled: { type: "method", args: "()", detail: "() -> Promise<boolean>", info: "Returns whether scope filtering is enabled." },
    },
  },
  waypoints: {
    type: "namespace",
    detail: "Waypoints",
    info: "Read, resolve, and edit project waypoints (waypoints:read / waypoints:write).",
    children: {
      list: { type: "method", args: "()", detail: "() -> Promise<Waypoint[]>", info: "Lists active waypoints sorted by hostname." },
      text: { type: "method", args: "()", detail: "() -> Promise<string>", info: "Returns the open project's raw hosts-style waypoints text." },
      resolve: { type: "method", args: '("${1:app.internal:443}")', detail: "(target) -> Promise<string | null>", info: "Resolves a hostname or host:port against live waypoints." },
      add: { type: "method", args: '("${1:app.internal}", "${2:10.0.0.5}")', detail: "(hostname, override) -> Promise<WaypointList>", info: "Appends a waypoint surgically to the hosts text." },
      update: { type: "method", args: '("${1:app.internal}", "${2:10.0.0.6}")', detail: "(hostname, override) -> Promise<WaypointList>", info: "Updates a waypoint surgically in the hosts text." },
      remove: { type: "method", args: '("${1:app.internal}")', detail: "(hostname) -> Promise<WaypointList>", info: "Removes a waypoint surgically from the hosts text." },
      set_text: { type: "method", args: '("${1:10.0.0.5 app.internal\\n}")', detail: "(text) -> Promise<WaypointList>", info: "Validates and replaces the hosts text atomically." },
    },
  },
};

/**
 * Every `.m-*` class defined in `sdk/styles.css` (kept in sync by
 * `workshopAutocomplete.test.js`).
 */
export const SDK_CLASSES = {
  "m-page": "Full-height root layout container",
  "m-toolbar": "Top bar holding title and controls",
  "m-grow": "Flex spacer pushing trailing controls right",
  "m-panes": "Side-by-side panes (stacks on narrow screens)",
  "m-pane": "Single pane with head and scrollable body",
  "m-pane-head": "Pane title bar",
  "m-pane-body": "Scrollable pane content area",
  "m-pad": "Standard padding around text and fields",
  "m-splitter-h": "Vertical drag divider between side-by-side panes",
  "m-splitter-v": "Horizontal drag divider between stacked panes",
  "m-pager": "Horizontal swipeable pane container (scroll-snap)",
  "m-pager-pane": "Single full-width pane inside m-pager",
  "m-card": "Framed panel container for grouped controls or details",
  "m-chip": "Compact filter or metadata chip",
  "m-empty": "Centered empty-state placeholder",
  "m-kbd": "Monospace keyboard shortcut badge",
  "m-quiet": "Dimmed metadata / secondary text",
  "m-mono": "Monospace captured data (ids, paths, traffic)",
  "m-truncate": "Single-line ellipsis truncation",
  "m-label": "Uppercase group heading label",
  "m-error": "Error text beside or under a field",
  "m-btn": "Neutral button",
  "m-btn-sm": "Compact button for dense toolbars (pair with m-btn)",
  "m-btn-primary": "Primary action button (pair with m-btn)",
  "m-btn-tertiary": "Tertiary button for test cases (pair with m-btn)",
  "m-icon-btn": "Square icon-only button",
  "m-segments": "Segmented radio/toggle button group",
  "m-field": "Label + input field layout",
  "m-input": "Text input field",
  "m-input-sm": "Compact text input (pair with m-input)",
  "m-select": "Select dropdown field",
  "m-select-sm": "Compact select dropdown (pair with m-select)",
  "m-textarea": "Multi-line text input",
  "m-checkbox": "Checkbox input",
  "m-switch": "Toggle switch (input[type=checkbox] role=switch)",
  "m-table": "Dense data table with sticky header",
  "m-num": "Right-aligned numeric table cell",
  "m-fill": "Expanding table column with truncation",
  "m-tabs": "Tab list bar (role=tablist)",
  "m-badge": "Small neutral badge",
  "m-badge-success": "Success badge (pair with m-badge)",
  "m-badge-warning": "Warning badge (pair with m-badge)",
  "m-badge-error": "Error badge (pair with m-badge)",
  "m-badge-critical": "Critical severity badge",
  "m-badge-high": "High severity badge",
  "m-badge-medium": "Medium severity badge",
  "m-badge-low": "Low severity badge",
  "m-badge-informational": "Informational severity badge",
  "m-dot": "Neutral status dot",
  "m-dot-success": "Success status dot (pair with m-dot)",
  "m-dot-warning": "Warning status dot (pair with m-dot)",
  "m-dot-error": "Error status dot (pair with m-dot)",
  "m-highlight-1": "Highlight colour 1",
  "m-highlight-2": "Highlight colour 2",
  "m-highlight-3": "Highlight colour 3",
  "m-highlight-4": "Highlight colour 4",
  "m-highlight-5": "Highlight colour 5",
  "m-highlight-6": "Highlight colour 6",
  "m-highlight-7": "Highlight colour 7",
  "m-highlight-8": "Highlight colour 8",
  "m-method-POST": "POST HTTP method colour",
  "m-method-PUT": "PUT HTTP method colour",
  "m-method-PATCH": "PATCH HTTP method colour",
  "m-method-DELETE": "DELETE HTTP method colour",
  "m-status-1xx": "1xx status code colour",
  "m-status-2xx": "2xx status code colour",
  "m-status-3xx": "3xx status code colour",
  "m-status-4xx": "4xx status code colour",
  "m-status-5xx": "5xx status code colour",
  "m-status-pending": "Pending status colour",
};

/** CSS custom properties exposed by the Rig interface stylesheet. */
export const SDK_VARS = {
  "--m-page": "Page background",
  "--m-panel": "Panel surface background",
  "--m-raised": "Raised surface background",
  "--m-line": "Divider / border line colour",
  "--m-row-line": "Subtle table row divider colour",
  "--m-hover": "Row hover background",
  "--m-selected": "Selected row background",
  "--m-field": "Input field fill background",
  "--m-text": "Primary text colour",
  "--m-link": "Link colour",
  "--m-success-text": "Success text colour",
  "--m-warning-text": "Warning text colour",
  "--m-error-text": "Error text colour",
  "--m-diff-add": "Diff addition line background",
  "--m-diff-del": "Diff deletion line background",
  "--m-diff-add-text": "Diff addition text colour",
  "--m-diff-del-text": "Diff deletion text colour",
  "--m-font": "UI sans font family",
  "--m-mono": "Monospace font family",
  "--m-text-3xs": "0.625rem dense badge/count size",
  "--m-text-2xs": "0.6875rem dense table/mono size",
  "--m-text-xs": "0.75rem body text size",
  "--m-text-sm": "0.875rem section heading size",
  "--m-text-base": "1rem page title size",
  "--m-scale": "User text scale multiplier",
  "--m-critical": "Critical severity background",
  "--m-high": "High severity background",
  "--m-medium": "Medium severity background",
  "--m-low": "Low severity background",
  "--m-informational": "Informational severity background",
  "--m-on-critical": "Text on critical severity",
  "--m-on-high": "Text on high severity",
  "--m-on-medium": "Text on medium severity",
  "--m-on-low": "Text on low severity",
  "--m-on-informational": "Text on informational severity",
  "--m-highlight-1": "Highlight 1 colour",
  "--m-highlight-2": "Highlight 2 colour",
  "--m-highlight-3": "Highlight 3 colour",
  "--m-highlight-4": "Highlight 4 colour",
  "--m-highlight-5": "Highlight 5 colour",
  "--m-highlight-6": "Highlight 6 colour",
  "--m-highlight-7": "Highlight 7 colour",
  "--m-highlight-8": "Highlight 8 colour",
};

function completeSdk(context) {
  const match = context.matchBefore(/(?:window\.)?marasi(?:\.[a-zA-Z0-9_]*)*/);
  if (!match) return null;
  const raw = match.text.startsWith("window.") ? match.text.slice("window.".length) : match.text;
  const dot = raw.lastIndexOf(".");
  if (dot < 0) return null;

  const prefix = raw.slice(0, dot);
  const suffix = raw.slice(dot + 1);
  const from = context.pos - suffix.length;

  const parts = prefix.split(".");
  if (parts[0] !== "marasi") return null;

  let entries = null;
  if (parts.length === 1) {
    entries = SDK_METHODS;
  } else if (parts.length === 2 && SDK_METHODS[parts[1]]?.children) {
    entries = SDK_METHODS[parts[1]].children;
  }
  if (!entries) return null;

  const options = Object.entries(entries)
    .filter(([name]) => name.startsWith(suffix))
    .map(([name, item]) => {
      if (item.type === "method") {
        return snippetCompletion(`${name}${item.args}`, {
          label: name,
          type: "method",
          detail: item.detail,
          info: item.info,
          boost: 95,
        });
      }
      return {
        label: name,
        type: item.type === "namespace" ? "namespace" : "property",
        detail: item.detail,
        info: item.info,
        boost: 95,
      };
    });

  return options.length ? { from, options, validFor: /^[a-zA-Z0-9_]*$/ } : null;
}

function completeCss(context) {
  const varMatch = context.matchBefore(/--m-[a-zA-Z0-9_-]*/);
  if (varMatch) {
    const options = Object.entries(SDK_VARS)
      .filter(([name]) => name.startsWith(varMatch.text))
      .map(([name, desc]) => ({ label: name, type: "variable", detail: desc, boost: 90 }));
    if (options.length) return { from: varMatch.from, options, validFor: /^--m-[a-zA-Z0-9_-]*$/ };
  }

  const classMatch = context.matchBefore(/\.m-[a-zA-Z0-9_-]*/);
  if (classMatch) {
    const prefix = classMatch.text.slice(1);
    const options = Object.entries(SDK_CLASSES)
      .filter(([name]) => name.startsWith(prefix))
      .map(([name, desc]) => ({ label: `.${name}`, type: "class", detail: desc, boost: 90 }));
    if (options.length) return { from: classMatch.from, options, validFor: /^\.m-[a-zA-Z0-9_-]*$/ };
  }

  return null;
}

function completeHtmlClassAttr(context) {
  // Look back within the current line/tag for `class="...` or `class='...`
  const before = context.state.doc.sliceString(Math.max(0, context.pos - 200), context.pos);
  const attr = before.match(/\bclass\s*=\s*(["'])([^"']*)$/);
  if (!attr) return null;
  const tail = attr[2];
  const tokenMatch = tail.match(/(?:^|\s)(m-[a-zA-Z0-9_-]*|m-?)$/);
  if (!tokenMatch) return null;
  const prefix = tokenMatch[1];
  const from = context.pos - prefix.length;
  const options = Object.entries(SDK_CLASSES)
    .filter(([name]) => name.startsWith(prefix))
    .map(([name, desc]) => ({ label: name, type: "class", detail: desc, boost: 95 }));
  return options.length ? { from, options, validFor: /^m-[a-zA-Z0-9_-]*$/ } : null;
}

// Detects whether `pos` in an HTML document is inside `<script>...</script>` or `<style>...</style>`.
function htmlSectionAt(doc, pos) {
  const before = doc.slice(0, pos).toLowerCase();
  const lastScriptOpen = before.lastIndexOf("<script");
  const lastScriptClose = before.lastIndexOf("</script");
  if (lastScriptOpen > lastScriptClose && before.indexOf(">", lastScriptOpen) !== -1) return "script";

  const lastStyleOpen = before.lastIndexOf("<style");
  const lastStyleClose = before.lastIndexOf("</style");
  if (lastStyleOpen > lastStyleClose && before.indexOf(">", lastStyleOpen) !== -1) return "style";

  return "html";
}

/**
 * Creates a CodeMirror completion source for Rig interface files (`html`, `css`, or `js`).
 */
export function createInterfaceCompletionSource({ kind = "html" } = {}) {
  return function completeInterface(context) {
    if (kind === "js") return completeSdk(context);
    if (kind === "css") return completeCss(context);

    const section = htmlSectionAt(context.state.doc.toString(), context.pos);
    if (section === "script") return completeSdk(context);
    if (section === "style") return completeCss(context);
    return completeHtmlClassAttr(context);
  };
}
