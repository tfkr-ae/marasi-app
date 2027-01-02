// Marasi App's SDK for rig interfaces, version 1: `window.marasi`.
//
// The app puts it into every interface, so there is nothing to import. Keep
// this file in your project for your editor and type checker. It comes from
// frontend/src/lib/extensions/interface/sdk/marasi.d.ts in the marasi-app
// repository; take a newer copy from there.
//
// `ready` and the namespaces' methods answer with a promise, but for the ones
// that listen. A refused call rejects with a Marasi.SDKError, whose `code`
// says why. Names, arguments and results are the Lua API's
// (`marasi rig api`), with null for nil and a Uint8Array for bytes.
//
// In JSDoc, name a type as `Marasi.PairSummary`.

declare const marasi: Marasi.SDK;

interface Window {
  readonly marasi: Marasi.SDK;
}

declare namespace Marasi {
  interface SDK {
    /** Resolves once the app answers. Calls made before that wait by themselves. */
    ready(): Promise<void>;
    /** Calls a route of the rig's own routes.lua. Empty Lua tables `{}` serialize as JSON `[]`; return `marasi.empty_object()` from Lua when a field must be `{}`. */
    call<Result = any>(route: string, input?: unknown): Promise<Result>;
    /** Runs `callback` with the payload of each of the rig's own events: what its Lua sent with `marasi:emit`. */
    on<Payload = any>(event: string, callback: (payload: Payload) => void): Unsubscribe;
    /** Runs `callback` when events may have been missed. Read again what you show. */
    on_resync(callback: () => void): Unsubscribe;
    /** Writes to the rig's Logs tab. Uncaught errors, console.error and console.warn go there by themselves. */
    log(message: string, level?: LogLevel): Promise<void>;
    /**
     * The store `name`: the same one each time, starting at `initial`. Svelte's
     * `$` works on it. With `persist` its value, which must be JSON, is kept in
     * the project; without, it lasts until the interface starts afresh.
     */
    store<Value>(name: string, initial: Value, options?: StoreOptions): Store<Value>;
    /** Read-only metadata about this rig and the open project. Populated before `ready()` resolves. */
    readonly info: RigInfo;
    readonly settings: Settings;
    readonly documents: Documents;
    readonly ui: UI;
    readonly traffic: Traffic;
    readonly websocket: WebSocket;
    readonly streams: Streams;
    readonly logbook: Logbook;
    readonly launchpad: Launchpad;
    readonly scope: Scope;
    readonly waypoints: Waypoints;
  }

  // ---- Shared ----

  /** Stops what it was returned for. */
  type Unsubscribe = () => void;
  type LogLevel = "info" | "warn" | "error";
  /** A UUID. */
  type ID = string;
  /** A time such as "2026-12-28T06:00:00.123Z": in UTC from a method, with the instance's own offset in an event. */
  type Time = string;
  /** What a method takes as bytes. A string is sent as UTF-8. */
  type Bytes = string | ArrayBuffer | ArrayBufferView;
  type Metadata = Record<string, any>;

  /** What a refused call rejects with. `code` is such as "permission_denied", "invalid_argument" or "not_found", or your own route's. */
  interface SDKError extends Error {
    code: string;
  }

  // ---- Stores ----

  interface StoreOptions {
    persist?: boolean;
  }
  interface Readable<Value> {
    /** Runs `run` with the value now, and at each change. */
    subscribe(run: (value: Value) => void): Unsubscribe;
  }
  interface Store<Value> extends Readable<Value> {
    set(value: Value): void;
    update(change: (value: Value) => Value): void;
    /** Resolves once the saved value was read, or couldn't be. */
    readonly ready: Promise<void>;
    /** Why the value couldn't be read or saved, or null. */
    readonly error: Readable<SDKError | null>;
  }

  // ---- Rig & project info ----

  interface RigInfo {
    readonly rig_id: ID;
    readonly package_id: string;
    readonly rig_version: string;
    readonly api_level: number;
    readonly development: boolean;
    /** Loaded project basename (without `.marasi`). */
    readonly project_name: string;
  }

  // ---- Settings ----

  interface Settings {
    /** The value of a setting that manifest.json declares. Only the researcher changes it. */
    get(key: string): Promise<string | number | boolean>;
    /** All declared settings and their current effective values. */
    get_all(): Promise<Record<string, string | number | boolean>>;
    /** Runs `callback` with the updated settings object whenever the researcher changes this rig's settings. */
    on_change(callback: (settings: Record<string, string | number | boolean>) => void): Unsubscribe;
  }

  // ---- Documents: the rig's own records in the project ----

  interface Documents {
    /** `kind` and `options.kind` are the same filter; `list(options)` works too. */
    list(kind?: string | DocumentListOptions | null, options?: DocumentListOptions): Promise<DocumentPage>;
    get(id: ID): Promise<Document>;
    /** At most 50. One that isn't there is left out. */
    batch_get(ids: ID[]): Promise<Document[]>;
    create(kind: string, options: DocumentCreateOptions): Promise<Document>;
    /** With `if_match`, only if nothing changed it since that revision. */
    update(id: ID, options: DocumentUpdateOptions): Promise<Document>;
    /** Answers without the body. */
    rename(id: ID, name: string, options?: DocumentRenameOptions | Revision): Promise<DocumentMetadata>;
    delete(id: ID): Promise<{ id: ID }>;
    list_attachments(document_id: ID): Promise<Attachment[]>;
    get_attachment(document_id: ID, attachment_id: ID): Promise<Attachment & { data: Uint8Array }>;
    create_attachment(document_id: ID, options: FileOptions): Promise<Attachment>;
    delete_attachment(document_id: ID, attachment_id: ID): Promise<{ id: ID; document_id: ID }>;
    on<Name extends keyof DocumentEvents>(event: Name, callback: (payload: DocumentEvents[Name]) => void): Unsubscribe;
  }
  type Revision = number | string;
  interface DocumentListOptions {
    kind?: string;
    /** The `next_cursor` of the page before. */
    cursor?: string | null;
    /** At most 500, or 100 with `include_body`. */
    limit?: number;
    include_body?: boolean;
  }
  interface DocumentCreateOptions {
    name: string;
    /** Any JSON. */
    body: any;
    data_version?: number;
  }
  interface DocumentUpdateOptions {
    /** The whole new body. */
    body: any;
    name?: string;
    data_version?: number;
    if_match?: Revision;
  }
  interface DocumentRenameOptions {
    if_match?: Revision;
  }
  interface FileOptions {
    filename: string;
    mime_type?: string;
    data: Bytes;
  }
  interface DocumentMetadata {
    id: ID;
    owner_type: "rig";
    owner_id: ID;
    kind: string;
    name: string;
    revision: number;
    data_version: number;
    body_size: number;
    attachment_count: number;
    created_at: Time;
    updated_at: Time;
  }
  interface Document extends DocumentMetadata {
    body: any;
  }
  interface DocumentPage {
    /** With a `body` only when `include_body` asked for it. */
    items: (DocumentMetadata & { body?: any })[];
    next_cursor: string | null;
  }
  interface Attachment {
    id: ID;
    document_id: ID;
    filename: string;
    mime_type: string;
    size: number;
    created_at: Time;
  }
  interface DocumentRef {
    id: ID;
    owner_type: "rig";
    owner_id: ID;
    kind: string;
  }
  interface DocumentEvents {
    created: DocumentMetadata;
    updated: DocumentMetadata;
    deleted: DocumentRef;
    "attachment.created": Attachment & DocumentRef;
    "attachment.deleted": DocumentRef & { document_id: ID };
  }

  // ---- The app's page ----

  interface UI {
    /** Shows a short toast, with the rig's name before it. "neutral" by default. */
    toast(message: string, kind?: ToastKind): Promise<void>;
    /** Goes to an item, or runs a query in the Ledger. Needs ui:navigate, and works only while the interface is on screen. */
    open(target: Target): Promise<void>;
    /** Copies a text. Works only straight after a click or key press. */
    copy(text: string): Promise<void>;
    /** Asks where to save a file. Works only straight after a click or key press. False when cancelled. */
    save_file(name: string, data: Bytes): Promise<boolean>;
    /** Asks the researcher to pick a local file. Works only straight after a click or key press. Null when cancelled. */
    open_file(options?: OpenFileOptions): Promise<OpenedFile | null>;
    /** Shows a native confirmation modal prefixed with the rig's name. Works only straight after a click or key press. */
    confirm(options: ConfirmOptions): Promise<boolean>;
    /** Opens Marasi App's native traffic pair picker. Needs traffic:read and works only straight after a click or key press. Null when cancelled. */
    pick_pairs(options?: PickPairsOptions): Promise<PairSummary[] | null>;
    /** Sends bytes or text into a new CyberChef recipe and opens CyberChef. Needs ui:navigate and works only straight after a click or key press; rejects with "unsupported" at phone widths. */
    send_to_cyberchef(data: Bytes, options?: SendToCyberChefOptions): Promise<void>;
    /** Registers page-scoped ⌘K commands surfaced under this rig's section while on screen (max 32). Pass `[]` to clear. */
    set_commands(commands: PageCommand[]): Promise<void>;
    /** Runs `callback` with the command id when the researcher runs a command registered via `set_commands`. */
    on_command(callback: (id: string) => void): Unsubscribe;
    /** Intercepts mobile Back (Android Back) while this interface is visible. Return `true` to stay on the page. */
    on_back(handler: () => boolean | Promise<boolean>): Unsubscribe;
    /** Runs `callback` when an action or notification opens this interface with a `focus` value. Buffers the latest value on cold open until subscribed. */
    on_focus(callback: (focus: string) => void): Unsubscribe;
    /** Sets or clears this rig's rail tile badge (`null`, `{}`, or `{ count: 0 }` with `dot` false clears). */
    set_badge(badge: BadgeOptions | null): Promise<void>;
    /** Prettifies an HTTP message or code body off-thread using Marasi App's formatters. */
    prettify(text: string, options?: PrettifyOptions): Promise<PrettifyResult>;
    /** Returns a curated Lucide SVG icon element matching Marasi App's stroke width and sizing. */
    icon(name: IconName, options?: { size?: number }): SVGSVGElement;
    /** Creates a resizable horizontal or vertical split container. */
    create_split(container: HTMLElement, config?: SplitConfig): SplitHandle;
    /** Creates a main-layout collapsible sidebar matching Marasi App's Dock (44 px strip, resize/snap-collapse, push/overlay swipes). */
    create_dock(container: HTMLElement, config: DockConfig): DockHandle;
    /** Creates a GPU-composited touch pager with tab bar, nested pager handoff, dock handoff, and CodeMirror selection guard. */
    create_pager(container: HTMLElement, config: PagerConfig): PagerHandle;
    /** Opens a clamped, keyboard-navigable context menu on desktop, or a native bottom action sheet on phone (`compact`) screens. Resolves to the chosen item's `id`, or `null` if dismissed. */
    show_menu(items: MenuItem[], options?: ShowMenuOptions): Promise<string | null>;
    /** Mounts a virtualized `.m-table` with DOM row pooling, sticky headers, resizable/sortable columns, keyboard navigation, multi-select, and context menu hooks. */
    create_virtual_table<Row = any>(container: HTMLElement, config: VirtualTableConfig<Row>): VirtualTableHandle<Row>;
    /** Creates a CodeMirror 6 editor with optional native 24 px header bar, long-string folding, and Prettify LRU. Requires `"editor": true` in manifest.json. */
    create_editor(container: HTMLElement, config?: EditorConfig): EditorHandle;
    /** Creates a worker-backed side-by-side or unified diff viewer. Requires `"editor": true` in manifest.json. */
    create_diff(container: HTMLElement, config: DiffConfig): DiffHandle;
    /** Creates a Ledger-style dual-rail HTTP pair view with command strip, collapsible rails, and unified mobile swipe stage. Requires `"editor": true` in manifest.json. */
    create_pair_view(container: HTMLElement, config?: PairViewConfig): PairViewHandle;
    /** The app's look now. The SDK's styles follow it by themselves. */
    readonly theme: Theme;
    on_theme(callback: (theme: Theme) => void): Unsubscribe;
  }
  type ToastKind = "neutral" | "success" | "warning" | "error";
  type BadgeTone = "neutral" | "warning" | "error";
  interface BadgeOptions {
    /** Non-negative integer count to show on the rail tile; 0 clears the count. */
    count?: number;
    /** Shows a status dot on the rail tile when true. */
    dot?: boolean;
    /** Visual tone of the badge ("neutral" by default). */
    tone?: BadgeTone;
  }
  type Target =
    | { type: "pair" | "finding" | "test_case" | "launchpad" | "messages"; id: ID }
    | { type: "query"; query: string }
    | { type: "rig_settings" };
  interface PageCommand {
    id: string;
    label: string;
    description?: string;
    group?: string;
  }
  interface PickPairsOptions {
    /** Allow picking multiple pairs instead of immediately returning on first click. */
    multiple?: boolean;
    /** Initial Marasi query to pre-filter the picker list. */
    query?: string;
    /** Heading shown in the picker modal, prefixed with the rig's name. */
    title?: string;
  }
  interface SendToCyberChefOptions {
    /** Optional name for the newly created CyberChef recipe. */
    name?: string;
  }
  interface OpenFileOptions {
    /** Preferred file extensions, such as `[".json", ".pem"]`. */
    accept?: string[];
    /** Maximum file size in bytes (default 5 MiB, ceiling 20 MiB). */
    max_bytes?: number;
  }
  interface OpenedFile {
    name: string;
    data: Uint8Array;
  }
  interface ConfirmOptions {
    title: string;
    message: string;
    confirm_label?: string;
    cancel_label?: string;
    destructive?: boolean;
  }
  type PrettifyKind = "http-request" | "http-response" | "json" | "html" | "js" | "css" | "xml" | "lua";
  interface PrettifyOptions {
    kind?: PrettifyKind;
  }
  interface PrettifyResult {
    text: string;
    changed: boolean;
  }
  /** Curated Lucide icon names supported by `marasi.ui.icon`, `show_menu`, and `create_pair_view` rails. */
  type IconName =
    | "bookmark"
    | "check"
    | "chevron-down"
    | "chevron-left"
    | "chevron-right"
    | "chevron-up"
    | "code"
    | "columns"
    | "copy"
    | "diff"
    | "download"
    | "external-link"
    | "eye"
    | "eye-off"
    | "filter"
    | "flag"
    | "highlighter"
    | "link"
    | "maximize"
    | "minimize"
    | "more-horizontal"
    | "panel-left-close"
    | "panel-left-open"
    | "panel-right-close"
    | "panel-right-open"
    | "pause"
    | "pencil"
    | "play"
    | "plus"
    | "refresh"
    | "search"
    | "send"
    | "shield-alert"
    | "sliders"
    | "sparkles"
    | "terminal"
    | "trash"
    | "unlink"
    | "upload"
    | "wrap-text"
    | "x";
  interface SplitConfig {
    direction?: "horizontal" | "vertical";
    ratio?: number;
    min_a?: number;
    min_b?: number;
    /** Auto-stack into vertical layout on compact screens when horizontal (default: true). */
    stack_on_compact?: boolean;
    store?: Store<number>;
    on_change?: (ratio: number) => void;
  }
  interface SplitHandle {
    readonly first: HTMLElement;
    readonly second: HTMLElement;
    set_ratio(ratio: number): void;
    readonly ratio: number;
    destroy(): void;
  }
  interface DockConfig {
    side?: "left" | "right";
    /** Vertical text label on the 44px collapsed strip. */
    label: string;
    /** Desktop sizing limits in px (defaults: width 320, max_width 560, snap_width 64). */
    width?: number;
    max_width?: number;
    snap_width?: number;
    /** Initial desktop state; mobile starts collapsed once unless overridden. */
    collapsed?: boolean;
    peek_on_hover?: boolean;
    /** Optional search button on the collapsed strip that expands and focuses this input. */
    search_input?: () => HTMLElement | null;
    store?: Store<{ width: number; collapsed: boolean }>;
    /** Close on phone when an element inside marked `data-dock-pick` is tapped (default: true). */
    close_on_pick?: boolean;
    /** Register with `on_back` so Android Back closes an open overlay dock first (default: true). */
    close_on_back?: boolean;
    on_change?: (state: { collapsed: boolean; width: number }) => void;
  }
  interface DockPullHandoff {
    readonly side: "left" | "right";
    move(gesture: unknown): boolean;
    end(gesture: unknown): void;
    cancel(): void;
  }
  interface DockHandle {
    readonly body: HTMLElement;
    readonly header_slot: HTMLElement;
    readonly main: HTMLElement;
    /** Pass into `create_pager({ pull_left / pull_right })` for continuous edge-swipe handoff. */
    readonly pull_handoff: DockPullHandoff;
    expand(options?: { focus_search?: boolean }): void;
    collapse(): void;
    toggle(): void;
    readonly state: Readonly<{ collapsed: boolean; width: number }>;
    destroy(): void;
  }
  interface PagerPaneDef {
    id: string;
    label: string;
    badge?: string;
  }
  interface PagerConfig {
    panes: PagerPaneDef[];
    active?: string;
    /** Render and keep synced with an `.m-tabs` bar (default: true). */
    tabs?: boolean;
    swipe?: "compact" | "always" | "never";
    pull_left?: DockPullHandoff;
    pull_right?: DockPullHandoff;
    on_change?: (id: string, index: number) => void;
  }
  interface PagerHandle {
    pane(id: string): HTMLElement;
    set_active(id: string, options?: { animate?: boolean }): void;
    set_panes(panes: PagerPaneDef[]): void;
    readonly active: string;
    destroy(): void;
  }
  type MenuItem =
    | {
        id: string;
        label: string;
        icon?: IconName;
        shortcut?: string;
        tone?: "default" | "danger";
        checked?: boolean;
        disabled?: boolean;
        /** Subtle subline shown under the label in the mobile bottom action sheet. */
        description?: string;
      }
    | { divider: true; label?: string };
  interface ShowMenuOptions {
    /** Anchor element (aligns menu below/above anchor on desktop). */
    anchor?: HTMLElement;
    /** Viewport x coordinate in px (e.g. from a `contextmenu` event). */
    x?: number;
    /** Viewport y coordinate in px (e.g. from a `contextmenu` event). */
    y?: number;
    /** Heading shown at the top of the mobile bottom sheet (and used as `aria-label`). */
    title?: string;
    /** Secondary text shown under `title` in the mobile bottom sheet. */
    subtitle?: string;
  }
  interface VirtualColumn<Row = any> {
    id: string;
    label: string;
    /** Initial width in px, or `"fill"` (expands to remaining space). */
    width?: number | "fill";
    min_width?: number;
    max_width?: number;
    align?: "left" | "right" | "center";
    /** Drag-resizable column border; persists widths when `column_store` is provided. */
    resizable?: boolean;
    /** Clickable sortable header calling `on_sort`. */
    sortable?: boolean;
    /** Renders cell content into a recycled `<td>` element in place for zero-allocation scrolling. */
    render: (cell: HTMLTableCellElement, row: Row, index: number) => void;
  }
  interface VirtualTableConfig<Row = any> {
    columns: VirtualColumn<Row>[];
    /** Stable unique key per row (used for selection, highlights, and in-place updates). */
    row_key: (row: Row) => string;
    /** Fixed row height in px (defaults to 26 on desktop / 32 on touch). */
    row_height?: number;
    /** Extra rows rendered above and below the viewport (default: 8). */
    overscan?: number;
    /** Selection mode (default: `"single"`). */
    selection?: "none" | "single" | "multiple";
    /** Optional row highlight colour number (`1..8`). */
    row_highlight?: (row: Row) => number | null;
    /** Optional extra CSS class string per row. */
    row_class?: (row: Row) => string | null;
    /** Optional persisted column widths store (`marasi.store(..., {}, { persist: true })`). */
    column_store?: Store<Record<string, number>>;
    /** Empty-state text rendered with `.m-empty` when rows is empty. */
    empty_text?: string;
    on_select?: (selected_keys: string[], focused_row: Row | null) => void;
    /** Fired on double-click or `Enter`. */
    on_activate?: (row: Row, index: number) => void;
    on_sort?: (column_id: string, direction: "asc" | "desc") => void;
    /** Fired on right-click (desktop) or long-press (mobile); pairs directly with `show_menu()`. */
    on_row_context?: (row: Row, event: { x: number; y: number; anchor: HTMLElement }) => void;
  }
  interface VirtualTableHandle<Row = any> {
    /** Replaces the dataset without rebuilding pooled row DOM nodes. */
    set_rows(rows: Row[]): void;
    /** Fast O(1) per-row append for live streams. */
    append_rows(rows: Row[], options?: { stick_to_bottom?: boolean }): void;
    /** Fast O(1) per-row prepend for newest-first streams; preserves scroll offset when scrolled down. */
    prepend_rows(rows: Row[], options?: { preserve_scroll?: boolean }): void;
    /** Re-renders a single visible row by key if currently in the viewport window. */
    update_row(key: string, row: Row): void;
    set_columns(columns: VirtualColumn<Row>[]): void;
    set_selection(keys: string[], options?: { scroll?: boolean }): void;
    get_selection(): string[];
    scroll_to_key(key: string, align?: "nearest" | "center" | "start"): void;
    scroll_to_index(index: number, align?: "nearest" | "center" | "start"): void;
    /** Re-measure container height if resized outside `ResizeObserver`. */
    refresh(): void;
    destroy(): void;
  }
  type EditorLang = "http-request" | "http-response" | "json" | "html" | "js" | "css" | "xml" | "plain";
  type WrapMode = "auto" | "enabled" | "disabled";
  type EditorForm = "http" | "raw" | "hex";
  interface EditorHeaderConfig {
    title?: string;
    controls?: {
      prettify?: boolean;
      wrap?: boolean;
      search?: boolean;
      copy?: boolean;
      forms?: EditorForm[];
    };
    sync_prefs?: "request" | "response";
  }
  interface EditorState {
    readonly prettified: boolean;
    readonly wrap: boolean;
    readonly wrap_paused: boolean;
    readonly form: EditorForm;
    readonly busy: boolean;
  }
  interface EditorConfig {
    value?: string;
    lang?: EditorLang;
    readonly?: boolean;
    wrap?: boolean;
    wrap_mode?: WrapMode;
    prettified?: boolean;
    form?: EditorForm;
    header?: boolean | EditorHeaderConfig;
    on_change?: (value: string) => void;
    on_state_change?: (state: EditorState) => void;
  }
  interface EditorHandle {
    get_value(): string;
    set_value(value: string, options?: { lang?: EditorLang; reset_scroll?: boolean }): void;
    set_lang(lang: EditorLang): void;
    set_readonly(readonly: boolean): void;
    set_wrap(wrap: boolean): void;
    set_prettified(on: boolean): void;
    set_form(form: EditorForm): void;
    set_title(title: string): void;
    open_search(): void;
    focus(): void;
    readonly header_slot: HTMLElement | null;
    destroy(): void;
  }
  interface DiffConfig {
    left: string;
    right: string;
    left_label?: string;
    right_label?: string;
    lang?: EditorLang;
    mode?: "side-by-side" | "unified";
    wrap?: boolean;
    wrap_mode?: WrapMode;
    prettified?: boolean;
    form?: EditorForm;
    header?: boolean | EditorHeaderConfig;
  }
  interface DiffStats {
    readonly changed_lines: number;
    readonly truncated: boolean;
  }
  interface DiffHandle {
    update(next: Partial<DiffConfig>): void;
    get_stats(): DiffStats;
    readonly header_slot: HTMLElement | null;
    destroy(): void;
  }
  interface DrawerRailAction {
    id: string;
    label: string;
    icon: IconName;
    shortcut?: string;
    group?: string;
    tone?: "default" | "danger";
    active?: boolean;
    disabled?: boolean;
    badge_dot?: string;
  }
  interface DrawerRailConfig {
    label: string;
    expanded?: boolean;
    store?: Store<boolean>;
    /** Declarative icon rail (32px collapsed) + labeled shortcut rows (224px expanded). */
    actions?: DrawerRailAction[];
    on_action?: (id: string) => void;
    /** Mount custom DOM into `handle.left_rail_body` / `right_rail_body` when expanded. */
    custom_expanded?: boolean;
  }
  interface PairViewCommandStripConfig {
    title?: string;
    /** Top 2px highlight stripe colour, or null to hide. */
    highlight?: string | null;
    step?: { can_prev?: boolean; can_next?: boolean; on_step: (delta: -1 | 1) => void };
    maximisable?: boolean;
    on_maximise?: (maximised: boolean) => void;
    on_close?: () => void;
  }
  interface PairViewData {
    request?: string;
    response?: string;
    request_lang?: EditorLang;
    response_lang?: EditorLang;
    request_title?: string;
    response_title?: string;
  }
  interface PairViewConfig {
    value?: PairViewData;
    readonly?: boolean;
    command_strip?: boolean | PairViewCommandStripConfig;
    left_rail?: DrawerRailConfig;
    right_rail?: DrawerRailConfig;
    controls?: EditorHeaderConfig["controls"];
    /** Sync Prettify/Wrap defaults from `theme.editor_prefs` (default: true). */
    sync_prefs?: boolean;
    extra_panes?: { id: string; label: string; position?: "before" | "after" }[];
    on_change?: (side: "request" | "response", value: string) => void;
    on_pane_change?: (pane_id: string) => void;
  }
  interface PairViewHandle {
    set_pair(data: PairViewData): void;
    load_pair(pair_id: ID): Promise<void>;
    set_highlight(color: string | null): void;
    set_command_title(title: string): void;
    set_rail_actions(side: "left" | "right", actions: DrawerRailAction[]): void;
    set_rail_expanded(side: "left" | "right", expanded: boolean): void;
    set_active_pane(id: string): void;
    readonly request_editor: EditorHandle;
    readonly response_editor: EditorHandle;
    readonly command_slot: HTMLElement | null;
    readonly left_rail_body: HTMLElement | null;
    readonly right_rail_body: HTMLElement | null;
    extra_pane(id: string): HTMLElement | null;
    destroy(): void;
  }
  interface EditorPrefs {
    readonly wrap_mode: WrapMode;
    readonly prettify_request: boolean;
    readonly prettify_response: boolean;
    readonly wrap_request: boolean;
    readonly wrap_response: boolean;
  }
  interface Theme {
    readonly mode: "light" | "dark";
    /** 1 at the default text size. */
    readonly text_scale: number;
    /** The researcher's highlight colours by number, 1 to 8. Their names aren't here. */
    readonly highlights: Readonly<Record<number, string>>;
    /** Whether the app has its phone layout. */
    readonly compact: boolean;
    /** True on iOS/Android even at tablet/unfolded widths (mirrors `html.mobile`). */
    readonly mobile: boolean;
    readonly editor_prefs: EditorPrefs;
  }

  // ---- Traffic. Reading needs traffic:read, and changing traffic:write ----

  interface Traffic {
    /** A page of pairs, newest first unless `order_by` says otherwise. */
    list(options?: TrafficListOptions): Promise<PairPage>;
    get(id: ID): Promise<Pair>;
    count(options?: TrafficCountOptions): Promise<PairCount>;
    get_metadata(id: ID): Promise<Metadata>;
    get_note(id: ID): Promise<string | null>;
    /** The open project's highlight labels for numbers 1 to 8. Needs traffic:read. */
    highlight_labels(): Promise<Record<number, string>>;
    /** 1 to 8, or null for none. */
    set_highlight(id: ID, highlight: number | null): Promise<void>;
    /** Replaces all of it. */
    set_metadata(id: ID, metadata: Metadata): Promise<void>;
    /** Null or "" clears it. */
    set_note(id: ID, note: string | null): Promise<void>;
    on<Name extends keyof TrafficEvents>(event: Name, callback: (payload: TrafficEvents[Name]) => void): Unsubscribe;
  }
  interface TrafficListOptions {
    /** A query as the Ledger takes it. */
    query?: string;
    /** The same as `query`. */
    q?: string;
    /** Response content types to leave out, such as "image/*". */
    exclude?: string[];
    /** Leaves out pairs sent by an Armory run, a Launchpad launch, or a rig / Workshop RequestBuilder. */
    exclude_source?: ("armory" | "launchpad" | "rig")[];
    order_by?: string;
    /** The `next_cursor` or `prev_cursor` of a page. */
    cursor?: string | null;
    direction?: "forward" | "backward";
    /** The `as_of` of the first page, so that new traffic doesn't move the others. */
    as_of?: ID | null;
    /** At most 500. */
    limit?: number;
  }
  interface TrafficCountOptions {
    query?: string;
    /** The same as `query`. */
    q?: string;
    exclude?: string[];
    exclude_source?: ("armory" | "launchpad" | "rig")[];
    as_of?: ID | null;
    /** Counts only pairs newer than this one. */
    after?: ID;
  }
  interface PairPage {
    items: PairSummary[];
    next_cursor: string | null;
    prev_cursor: string | null;
    as_of: ID | null;
    index: SearchIndex;
  }
  interface PairCount {
    count: number;
    /** Whether there are more than `count`. */
    capped: boolean;
    index: SearchIndex;
  }
  interface SearchIndex {
    /** While false, a text search can miss pairs. */
    complete: boolean;
  }
  interface PairSummary {
    id: ID;
    /** In the order of capture. */
    number: number;
    scheme: string;
    method: string;
    host: string;
    /** With its query. */
    path: string;
    status: string;
    /** -1 while there is no response. */
    status_code: number;
    content_type: string;
    length: string;
    metadata: Metadata;
    requested_at: Time;
    responded_at: Time | null;
    highlight: number | null;
    upstream_proxy: Route | null;
    client_protocol: string;
    origin_protocol: string;
    streamed: Streamed | null;
    /** Only for gRPC. */
    grpc_status?: number;
    index_cut: IndexCut;
    /** Where a text search found it. */
    matched_in?: string[];
  }
  interface Pair {
    id: ID;
    number: number;
    note: string;
    metadata: Metadata;
    highlight: number | null;
    request: PairRequest;
    response: PairResponse;
    upstream_proxy: Route | null;
    client_protocol: string;
    origin_protocol: string;
    streamed: Streamed | null;
    /** Only for gRPC. */
    grpc_status?: number;
    index_cut: IndexCut;
  }
  interface PairRequest {
    id: ID;
    metadata: Metadata;
    scheme: string;
    method: string;
    host: string;
    path: string;
    /** The whole message, head and body. */
    raw: Uint8Array;
    requested_at: Time;
  }
  interface PairResponse {
    id: ID;
    metadata: Metadata;
    status: string;
    /** -1 while there is no response. */
    status_code: number;
    content_type: string;
    length: string;
    /** The whole message, head and body. Empty while there is no response. */
    raw: Uint8Array;
    responded_at: Time | null;
  }
  /** The upstream proxy that carried a pair. Both are "" for none. */
  interface Route {
    name: string;
    address: string;
  }
  interface Streamed {
    request: StreamedDirection | null;
    response: StreamedDirection | null;
  }
  interface StreamedDirection {
    /** Such as "grpc", "sse" or "ndjson". */
    framing: string;
    /** Such as "complete" or "reset". Null while it is live. */
    ending: string | null;
  }
  /** Whether a text search reads only the start of a body. */
  interface IndexCut {
    request_body: boolean;
    response_body: boolean;
  }
  interface TrafficEvents {
    request: {
      id: ID;
      number: number;
      scheme: string;
      method: string;
      host: string;
      path: string;
      metadata: Metadata;
      requested_at: Time;
      sitemap_node: string;
      client_protocol: string;
      origin_protocol: string;
      highlight?: number;
    };
    response: {
      id: ID;
      status: string;
      status_code: number;
      content_type: string;
      length: string;
      metadata: Metadata;
      responded_at: Time;
      upstream_proxy: Route | null;
      origin_protocol?: string;
      streamed?: Streamed;
      grpc_status?: number;
      highlight?: number | null;
    };
    /** Several pairs changed at once, a highlight included. */
    changed: {
      change: "highlight" | "metadata" | "note" | "link" | "unlink" | "delete";
      count: number;
      /** Which ones: their ids, or a query. */
      selection: any;
      target?: { kind: "launchpad" | "finding" | "test_case"; id: ID };
    };
    "metadata.updated": { id: ID; metadata: Metadata };
    "note.updated": { id: ID; note: string };
    "note.deleted": { id: ID };
  }

  // ---- WebSocket. Reading needs traffic:read ----

  interface WebSocket {
    /** Lists stored WebSocket connections, newest first (limit 1..500, default 200). */
    list(options?: WebSocketListOptions): Promise<WebSocketConnectionPage>;
    /** Returns one stored WebSocket connection by its connection UUID. */
    get(connection_id: ID): Promise<WebSocketConnection>;
    /** Returns the stored WebSocket connection opened by a traffic pair UUID. */
    get_by_request(request_id: ID): Promise<WebSocketConnection>;
    /** Searches and lists stored messages of one WebSocket connection, newest first (limit 1..500, default 200). */
    messages(connection_id: ID, options?: WebSocketMessagesOptions): Promise<WebSocketMessagePage>;
    /** Returns one stored WebSocket message in full, with its complete uncompressed payload. */
    message(connection_id: ID, message_id: ID): Promise<WebSocketMessage>;
    on<Name extends keyof WebSocketEvents>(event: Name, callback: (payload: WebSocketEvents[Name]) => void): Unsubscribe;
  }
  interface WebSocketListOptions {
    /** The `next_cursor` of the page before. */
    cursor?: string | null;
    /** Connections per page, 1 to 500 (default 200). */
    limit?: number;
  }
  interface WebSocketMessagesOptions {
    /** AIP-160 query over the connection's messages. */
    query?: string;
    /** The same as `query`. */
    q?: string;
    direction?: "client" | "server";
    /** The `next_cursor` of the page before. */
    cursor?: string | null;
    /** Messages per page, 1 to 500 (default 200). */
    limit?: number;
    /** Cap each payload to at most this many leading bytes (>= 0); populates `payload_size` and `payload_truncated`. */
    payload_prefix?: number;
  }
  interface WebSocketDeflate {
    server_no_context_takeover: boolean;
    client_no_context_takeover: boolean;
    server_max_window_bits: number;
    client_max_window_bits: number;
  }
  interface WebSocketConnection {
    id: ID;
    request_id: ID;
    state: string;
    transport: string;
    host: string;
    path: string;
    started_at: Time;
    closed_at: Time | null;
    close_code: number;
    close_reason: string;
    deflate: WebSocketDeflate | null;
    removed_extensions: string[];
    message_count: number;
  }
  interface WebSocketConnectionPage {
    items: WebSocketConnection[];
    next_cursor: ID | null;
  }
  interface WebSocketMessage {
    id: ID;
    connection_id: ID;
    request_id: ID;
    direction: "client" | "server";
    opcode: number;
    frame_count: number;
    compressed: boolean;
    payload: Uint8Array;
    /** Present when `payload_prefix` was requested (or on prefix-capped live events). */
    payload_size?: number;
    /** Present when `payload_prefix` was requested (or on prefix-capped live events). */
    payload_truncated?: boolean;
    is_binary: boolean;
    created_at: Time;
    metadata: Metadata;
  }
  interface WebSocketMessagePage {
    items: WebSocketMessage[];
    next_cursor: ID | null;
    index: SearchIndex;
  }
  interface WebSocketEvents {
    message: WebSocketMessage;
    opened: WebSocketConnection;
    closed: WebSocketConnection;
  }

  // ---- Streams. Reading needs traffic:read ----

  interface Streams {
    /** Searches and lists stored stream messages of one streamed pair, oldest first (limit 1..500, default 200). */
    messages(pair_id: ID, options?: StreamMessagesOptions): Promise<StreamMessagePage>;
    /** Returns one stored stream message with its decoded text form (`text` and `form`; null when none). */
    message(pair_id: ID, message_id: ID, options?: StreamMessageOptions): Promise<StreamMessageWithText>;
    on<Name extends keyof StreamEvents>(event: Name, callback: (payload: StreamEvents[Name]) => void): Unsubscribe;
  }
  interface StreamMessagesOptions {
    /** AIP-160 query over the pair's messages. */
    query?: string;
    /** The same as `query`. */
    q?: string;
    direction?: "request" | "response";
    /** The `next_cursor` of the page before. */
    cursor?: string | null;
    /** Messages per page, 1 to 500 (default 200). */
    limit?: number;
  }
  interface StreamMessageOptions {
    /** Protobuf text form: `"named"` (requires matching schema) or `"protoscope"`. */
    form?: "named" | "protoscope";
  }
  interface StreamMessage {
    id: ID;
    pair_id: ID;
    direction: "request" | "response";
    framing: string;
    flags: number | null;
    /** Decompressed payload without its envelope; null only on truncated live events. */
    payload: Uint8Array | null;
    compressed: boolean;
    created_at: Time;
    metadata: Metadata;
  }
  interface StreamMessageWithText extends StreamMessage {
    text: string | null;
    form: "named" | "protoscope" | null;
  }
  interface StreamMessagePage {
    items: StreamMessage[];
    next_cursor: ID | null;
    index: SearchIndex;
  }
  interface StreamMessageEvent extends StreamMessage {
    payload_truncated: boolean;
  }
  interface StreamEvents {
    message: StreamMessageEvent;
  }

  // ---- Logbook. Reading needs logbook:read, and changing logbook:write ----

  interface Logbook {
    list_findings(): Promise<Finding[]>;
    get_finding(id: ID): Promise<Finding & RecordContents & { retests: FindingRetestDetail[] }>;
    create_finding(fields: FindingCreateFields): Promise<Finding>;
    update_finding(id: ID, fields: FindingFields): Promise<Finding>;
    delete_finding(id: ID): Promise<void>;
    link_finding(finding_id: ID, request_id: ID): Promise<void>;
    unlink_finding(finding_id: ID, request_id: ID): Promise<void>;
    create_finding_artifact(finding_id: ID, artifact: FileOptions): Promise<Artifact>;
    list_finding_retests(finding_id: ID): Promise<FindingRetestDetail[]>;
    get_finding_retest(finding_id: ID, retest_id: ID): Promise<FindingRetestDetail>;
    create_finding_retest(finding_id: ID, fields: FindingRetestCreateFields): Promise<FindingRetest>;
    update_finding_retest(finding_id: ID, retest_id: ID, fields: FindingRetestFields): Promise<FindingRetest>;
    delete_finding_retest(finding_id: ID, retest_id: ID): Promise<void>;
    link_finding_retest(finding_id: ID, retest_id: ID, request_id: ID): Promise<void>;
    unlink_finding_retest(finding_id: ID, retest_id: ID, request_id: ID): Promise<void>;
    list_test_cases(): Promise<TestCase[]>;
    get_test_case(id: ID): Promise<TestCase & RecordContents>;
    create_test_case(fields: TestCaseCreateFields): Promise<TestCase>;
    update_test_case(id: ID, fields: TestCaseFields): Promise<TestCase>;
    delete_test_case(id: ID): Promise<void>;
    link_test_case(test_case_id: ID, request_id: ID): Promise<void>;
    unlink_test_case(test_case_id: ID, request_id: ID): Promise<void>;
    create_test_case_artifact(test_case_id: ID, artifact: FileOptions): Promise<Artifact>;
    get_artifact(id: ID): Promise<Artifact & { data: Uint8Array }>;
    delete_artifact(id: ID): Promise<void>;
    on<Name extends keyof LogbookEvents>(event: Name, callback: (payload: LogbookEvents[Name]) => void): Unsubscribe;
  }
  interface LogbookEvents {
    "finding.created": Finding;
    "finding.updated": Finding;
    "finding.deleted": { id: ID };
    "finding.linked": { finding_id: ID; id: ID };
    "finding.unlinked": { finding_id: ID; id: ID };
    "finding.retest.created": FindingRetest;
    "finding.retest.updated": FindingRetest;
    "finding.retest.deleted": { finding_id: ID; id: ID };
    "finding.retest.linked": { finding_id: ID; retest_id: ID; id: ID };
    "finding.retest.unlinked": { finding_id: ID; retest_id: ID; id: ID };
    "test_case.created": TestCase;
    "test_case.updated": TestCase;
    "test_case.deleted": { id: ID };
    "test_case.linked": { test_case_id: ID; id: ID };
    "test_case.unlinked": { test_case_id: ID; id: ID };
    "artifact.created": Artifact;
    "artifact.deleted": { id: ID };
  }
  type RetestStatus = "Fixed" | "Partial" | "Vulnerable";
  interface FindingFields {
    title?: string;
    /** "Critical", "High", "Medium", "Low" or "Informational". */
    severity?: string;
    cvss_vector?: string;
    cvss_score?: number;
    writeup?: string;
    treatment_plan?: string;
    /** Null or "" takes it out of its test case. */
    test_case_id?: ID | null;
  }
  interface FindingCreateFields extends FindingFields {
    title: string;
    /** The pairs to link. */
    requests?: ID[];
  }
  interface FindingRetestFields {
    /** "Fixed", "Partial" or "Vulnerable". */
    status?: string;
    note?: string;
    tested_at?: Time;
  }
  interface FindingRetestCreateFields extends FindingRetestFields {
    /** "Fixed", "Partial" or "Vulnerable". */
    status: string;
    /** The pairs to link. */
    requests?: ID[];
  }
  interface TestCaseFields {
    title?: string;
    description?: string;
    category?: string;
    tags?: string[];
    note?: string;
  }
  interface TestCaseCreateFields extends TestCaseFields {
    title: string;
    /** The pairs to link. */
    requests?: ID[];
  }
  interface Finding {
    id: ID;
    test_case_id: ID | null;
    title: string;
    severity: string;
    cvss_vector: string;
    cvss_score: number;
    writeup: string;
    treatment_plan: string;
    created_at: Time;
  }
  interface FindingRetest {
    id: ID;
    finding_id: ID;
    status: RetestStatus;
    note: string;
    tested_at: Time;
    created_at: Time;
  }
  interface FindingRetestDetail extends FindingRetest {
    items: PairSummary[];
  }
  interface TestCase {
    id: ID;
    title: string;
    description: string;
    category: string;
    tags: string[];
    note: string;
    created_at: Time;
  }
  interface ArtifactMetadata {
    id: ID;
    filename: string;
    mime_type: string;
    size: number;
    created_at: Time;
  }
  interface Artifact extends ArtifactMetadata {
    test_case_id: ID | null;
    finding_id: ID | null;
  }
  interface RecordContents {
    items: PairSummary[];
    artifacts: ArtifactMetadata[];
  }

  // ---- Launchpad. Reading needs launchpad:read, and changing launchpad:write ----

  interface Launchpad {
    list(): Promise<LaunchpadListItem[]>;
    /** With its entries, or those that `options` matches. */
    get(id: ID, options?: LaunchpadGetOptions): Promise<LaunchpadListItem & { items: LaunchpadEntry[]; index: SearchIndex }>;
    create(name: string | LaunchpadCreateFields, description?: string): Promise<LaunchpadSummary>;
    update(id: ID, fields: LaunchpadFields): Promise<LaunchpadSummary>;
    /** Refused while a launch is pending. */
    delete(id: ID): Promise<void>;
    link(launchpad_id: ID, request_id: ID): Promise<void>;
    unlink(launchpad_id: ID, request_id: ID): Promise<void>;
    /** "" clears the name. */
    rename_entry(launchpad_id: ID, request_id: ID, name: string): Promise<void>;
    /** Moves entries, or puts them in another order. Gives their ids in the new one. */
    move_entries(launchpad_id: ID, options: MoveOptions): Promise<ID[]>;
    on<Name extends keyof LaunchpadEvents>(event: Name, callback: (payload: LaunchpadEvents[Name]) => void): Unsubscribe;
  }
  interface LaunchpadEvents {
    created: LaunchpadSummary;
    updated: LaunchpadSummary;
    deleted: { id: ID };
    linked: { launchpad_id: ID; request_id: ID };
    unlinked: { launchpad_id: ID; request_id: ID };
    entry_renamed: { launchpad_id: ID; request_id: ID; name: string };
    entries_moved: { source_launchpad_id: ID; target_launchpad_id: ID; request_ids: ID[] };
  }
  interface LaunchpadGetOptions {
    query?: string;
    /** The same as `query`. */
    q?: string;
    exclude?: string[];
    order_by?: string;
  }
  interface LaunchpadFields {
    name?: string;
    description?: string;
  }
  interface LaunchpadCreateFields extends LaunchpadFields {
    name: string;
  }
  interface MoveOptions {
    request_ids: ID[];
    /** The same launchpad when left out. */
    target_launchpad_id?: ID;
    /** At the end when left out. */
    before_request_id?: ID;
  }
  interface LaunchpadSummary {
    id: ID;
    name: string;
    description: string;
  }
  interface LaunchpadListItem extends LaunchpadSummary {
    entry_count: number;
    /** The newest entry's, or null. */
    last_status_code: number | null;
    /** Distinct lowercased hosts across entries, ordered by frequency then recency. */
    hosts: string[];
  }
  interface LaunchpadEntry extends PairSummary {
    /** The entry's own name, "" for none. */
    name: string;
  }

  // ---- Scope. Needs scope:read ----

  interface Scope {
    rules(): Promise<ScopeRule[]>;
    /** `[in_scope, rule_id]`: Lua's two values. The id is null when no rule decided. */
    check(url: string): Promise<[in_scope: boolean, rule_id: number | null]>;
    /** Where a request that no rule matches falls. */
    default_policy(): Promise<"in" | "out">;
    /** While false, everything is in scope. */
    enabled(): Promise<boolean>;
  }
  /** Each pattern is a Go regular expression for the whole part, "" for anything. */
  interface ScopeRule {
    id: number;
    action: "include" | "exclude";
    scheme: string;
    host: string;
    port: string;
    path: string;
    enabled: boolean;
    note: string;
    owner: "project" | "global" | "rig";
    owner_id: string;
    orphaned: boolean;
  }

  // ---- Waypoints. Reading needs waypoints:read, and changing waypoints:write ----

  interface Waypoints {
    /** Active waypoints sorted by hostname. */
    list(): Promise<Waypoint[]>;
    /** The open project's raw hosts-style waypoints text. */
    text(): Promise<string>;
    /** Resolves a hostname or host:port against live waypoints, following chains, or null when unmatched. */
    resolve(target: string): Promise<string | null>;
    /** Appends a waypoint surgically to the hosts text and returns the resulting items and text. */
    add(hostname: string, override: string): Promise<WaypointList>;
    /** Updates a waypoint surgically in the hosts text and returns the resulting items and text. */
    update(hostname: string, override: string): Promise<WaypointList>;
    /** Removes a waypoint surgically from the hosts text and returns the resulting items and text. */
    remove(hostname: string): Promise<WaypointList>;
    /** Validates and replaces the hosts text atomically and returns the resulting items and text. */
    set_text(text: string): Promise<WaypointList>;
  }
  interface Waypoint {
    hostname: string;
    override: string;
  }
  interface WaypointList {
    items: Waypoint[];
    text: string;
  }
}
