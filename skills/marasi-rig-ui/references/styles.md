# Styles for a Rig interface

Every interface gets these classes and CSS variables from Marasi App, unless its manifest says `"styles": false`. They look like the app's own pages, and follow light and dark, text size and the researcher's highlight colours by themselves.

They are in a CSS layer, so any rule of yours wins. Plain elements (`body`, headings, links, `code`) are styled too. The test in `frontend/interfaceTheme.test.js` keeps this list complete.

## Layout

| Class | For |
|---|---|
| `m-page` | The whole page, usually on `body` or your root element. It uses `height: 100%` and holds an `m-toolbar`, `m-tabs` and `m-panes` under each other. Mounting directly on `document.body` (as `starter/src/main.js` does) fills the viewport because `html` and `body` have `height: 100%`; if you mount inside a wrapper element (such as `<div id="app">`), give that wrapper `height: 100%`. |
| `m-toolbar` | The bar at the top: an `h1`, then its controls. |
| `m-grow` | Takes the room there is, so what follows sits at the end. |
| `m-panes` | Panes side by side. On a narrow screen they go under each other. |
| `m-pane` | One pane, holding `m-pane-head` and `m-pane-body`. |
| `m-pane-head` | A pane's title line. |
| `m-pane-body` | The part of a pane that scrolls. |
| `m-pad` | Room around text and fields. A table needs none. |
| `m-splitter-h` | Vertical drag divider between side-by-side panes (horizontal resize). On `pointerdown`, call `event.preventDefault()` and `setPointerCapture(event.pointerId)`, and set `data-dragging="true"` while dragging (the SDK suppresses page text selection while `data-dragging="true"` is active). Hidden when `m-panes` stacks on a narrow screen. |
| `m-splitter-v` | Horizontal drag divider between stacked panes (vertical resize). On `pointerdown`, call `event.preventDefault()` and `setPointerCapture(event.pointerId)`, and set `data-dragging="true"` while dragging (the SDK suppresses page text selection while `data-dragging="true"` is active). |
| `m-pager` | Horizontal swipeable pane container (`scroll-snap-type: x mandatory`, `overscroll-behavior-x: contain`). Pair with `m-tabs` on a phone. |
| `m-pager-pane` | One full-width snap pane inside `m-pager`. |
| `m-card` | Framed surface container (`--m-panel` with a `--m-line` border) for grouped controls or detail cards. |
| `m-chip` | Compact filter or metadata chip. On a plain `<button class="m-chip">`, use `aria-pressed="true"` when active (`aria-selected` on a plain button triggers Svelte 5's `a11y_role_supports_aria_props_implicit` warning in `svelte-check`); reserve `aria-selected="true"` for elements with an explicit `role="option"` or `role="tab"`. |
| `m-empty` | Centered empty-state placeholder inside a pane or panel. |
| `m-kbd` | Monospace keyboard shortcut badge. |

```html
<div class="m-page">
  <header class="m-toolbar"><h1>Archive</h1><span class="m-grow"></span><button class="m-btn">Export</button></header>
  <div class="m-panes">
    <section class="m-pane">
      <div class="m-pane-head">Requests</div>
      <div class="m-pane-body"><!-- a table --></div>
    </section>
  </div>
</div>
```

## Text

| Class | For |
|---|---|
| `m-quiet` | Less important text. |
| `m-mono` | Captured data: traffic, ids, patterns. |
| `m-truncate` | One line, cut with an ellipsis. |
| `m-label` | The small heading over a group. |
| `m-error` | What went wrong, by a field. |

## Buttons

| Class | For |
|---|---|
| `m-btn` | A neutral button. |
| `m-btn-sm` | With `m-btn`: compact button for dense toolbars and subbars (grows to a 36 px touch target on touch screens). |
| `m-btn-primary` | With `m-btn`: the page's main action. |
| `m-btn-tertiary` | With `m-btn`: test cases only. |
| `m-icon-btn` | A square button with only an icon. Give it an `aria-label`. `aria-pressed="true"` shows it as on. |
| `m-segments` | Around a few buttons, one of which is chosen: `role="radiogroup"` with a label on it, `role="radio"` and `aria-checked` on each button. See [Keys](#keys). |

## Fields

| Class | For |
|---|---|
| `m-field` | Around a label and its field. On a narrow screen the label goes above. |
| `m-input` | A text input. |
| `m-input-sm` | With `m-input`: compact text input for dense toolbars (36 px tall on touch screens). |
| `m-select` | A `select`. |
| `m-select-sm` | With `m-select`: compact `select` for dense toolbars (36 px tall on touch screens). |
| `m-textarea` | A `textarea`. |
| `m-checkbox` | An `input type="checkbox"`. |
| `m-switch` | An `input type="checkbox"` that turns something on at once. Add `role="switch"`. |

The sandbox lets no form submit. Handle the button's click, and Enter in the field.

## Tables and tabs

| Class | For |
|---|---|
| `m-table` | A `table` of dense rows, whose heading stays in view. For rows that can be picked, give it `role="grid"` and a label, and each `tr` in its `tbody` an `aria-selected`. |
| `m-num` | A `th` or `td` in it that holds a number. |
| `m-fill` | The `th` and `td` of the column that takes the room the others leave, and cuts what doesn't fit. |
| `m-tabs` | `role="tablist"` with a label, around buttons with `role="tab"`, `aria-selected` and `aria-controls`: the id of what the tab shows, which has `role="tabpanel"`. |

A long path or host widens a column until the table scrolls sideways. Give one column `m-fill`, and any other that can grow a `max-width`. For large or live-streaming datasets (hundreds to 50,000+ rows), use `marasi.ui.create_virtual_table(container, config)` instead of rendering every `<tr>` into the DOM; it styles automatically with `m-table`, `m-empty`, `m-highlight-1..8`, and `--m-*` tokens. For row context menus or toolbar overflow actions, use `marasi.ui.show_menu(items, options)`, which renders a themed desktop menu or a mobile bottom action sheet automatically. A button in a cell is easy to hit when it fills it:

```html
<table class="m-table">
  <thead><tr><th>Method</th><th>Host</th><th class="m-fill">Path</th></tr></thead>
  <tbody>
    <tr><td>GET</td><td style="max-width: 12rem">api.example.com</td><td class="m-fill open"><button title="Open in the Ledger">/orders</button></td></tr>
  </tbody>
</table>
<style>
  .open { padding: 0 }
  .open button { display: block; width: 100%; padding: 0 6px; overflow: hidden; background: none; line-height: inherit; text-align: left; text-overflow: ellipsis }
  @media (pointer: coarse) { .open button { line-height: 2rem } }
</style>
```

## Keys

Segments, tabs and rows that can be picked are one stop for Tab each. Arrow keys move inside, and pick. The styles show the picked one by its attribute, and your code sets it:

```html
<div class="m-tabs" role="tablist" aria-label="Archive">
  <button role="tab" id="tab-requests" aria-controls="requests" aria-selected="true">Requests</button>
  <button role="tab" id="tab-rules" aria-controls="rules" aria-selected="false" tabindex="-1">Rules</button>
</div>
<div id="requests" role="tabpanel" aria-labelledby="tab-requests">…</div>
<div id="rules" role="tabpanel" aria-labelledby="tab-rules" hidden>…</div>

<div class="m-segments" role="radiogroup" aria-label="View">
  <button role="radio" aria-checked="true">Raw</button>
  <button role="radio" aria-checked="false" tabindex="-1">Render</button>
</div>

<table class="m-table" role="grid" aria-label="Requests">
  <tbody>
    <tr aria-selected="true" tabindex="0"><td>/orders</td></tr>
    <tr aria-selected="false" tabindex="-1"><td>/feed</td></tr>
  </tbody>
</table>

<script>
  // `group` holds the items, and `picked` is "aria-selected" or "aria-checked".
  function pickable(group, picked, onPick = () => {}) {
    const pick = (item) => {
      for (const one of group.children) {
        one.setAttribute(picked, String(one === item));
        one.tabIndex = one === item ? 0 : -1;
      }
      onPick(item);
    };
    group.addEventListener("click", ({ target }) => {
      const item = target.closest(`[${picked}]`);
      if (item) pick(item);
    });
    group.addEventListener("keydown", (event) => {
      const items = [...group.children];
      const at = items.indexOf(event.target.closest(`[${picked}]`));
      const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
      if (at < 0 || to === undefined) return;
      event.preventDefault();
      const item = items.at(to % items.length);
      pick(item);
      item.focus();
    });
  }
  pickable(document.querySelector("[role=tablist]"), "aria-selected", (tab) => {
    for (const panel of document.querySelectorAll("[role=tabpanel]")) panel.hidden = panel.id !== tab.getAttribute("aria-controls");
  });
  pickable(document.querySelector("[role=radiogroup]"), "aria-checked");
  pickable(document.querySelector("[role=grid] tbody"), "aria-selected");
</script>
```

## Badges, dots and highlights

| Class | For |
|---|---|
| `m-badge` | A small neutral label. |
| `m-badge-success`, `m-badge-warning`, `m-badge-error` | With `m-badge`: how something went. |
| `m-badge-critical`, `m-badge-high`, `m-badge-medium`, `m-badge-low`, `m-badge-informational` | With `m-badge`: a finding's severity. |
| `m-dot` | A round dot beside a status word. |
| `m-dot-success`, `m-dot-warning`, `m-dot-error` | With `m-dot`: what it reports. |
| `m-highlight-1`, `m-highlight-2`, `m-highlight-3`, `m-highlight-4`, `m-highlight-5`, `m-highlight-6`, `m-highlight-7`, `m-highlight-8` | A highlight's colour, on a `tr` or any other element. The number is a pair's `highlight`. |

## Methods and statuses

| Class | For |
|---|---|
| `m-method-POST`, `m-method-PUT`, `m-method-PATCH`, `m-method-DELETE` | A method's colour. Write `m-method-` and the method: any other has none. |
| `m-status-1xx`, `m-status-2xx`, `m-status-3xx`, `m-status-4xx`, `m-status-5xx` | A status code's colour. |
| `m-status-pending` | No response yet. |

## On a phone

A touch screen gets taller buttons, fields, tabs and table rows (including compact `-sm` controls), wider splitter hit targets, and no flash on a tap. Tabs that don't fit scroll sideways. A narrow screen stacks `m-panes` and `m-field`.

To let the researcher swipe horizontally between panes on a phone (such as Request, Response, and Diff), prefer `marasi.ui.create_pager(container, config)` (or `marasi.ui.create_pair_view` for HTTP pairs and `marasi.ui.create_dock` for collapsible sidebars), which automatically handle GPU `translate3d` swiping, axis locking, nested/dock handoff, CodeMirror selection guards, and Android Back. For simple CSS-only layouts without editors, place `m-pager-pane` children inside an `m-pager` container paired with `m-tabs`:

- **Sync tabs with scroll:** listen for `scroll` (or `scrollend`) on `.m-pager`, compute `Math.round(pager.scrollLeft / pager.clientWidth)`, and update `aria-selected` on the matching tab. When a tab is clicked, scroll with `pager.scrollTo({ left: index * pager.clientWidth, behavior: "smooth" })`.
- **Avoid horizontal-scroll and selection conflicts:** keep wide tables (`m-fill` + `max-width`) or code blocks constrained inside each `m-pager-pane`, and put `overscroll-behavior-x: contain` on any inner horizontal scroller so scrolling code or dragging text selection handles does not hijack pane swiping.
- **Step back cleanly:** register a `marasi.ui.on_back` handler while an inner detail view is open so Android Back returns to the list before leaving the rig.

## Variables

Use these for your own rules, and never a fixed colour: it would be wrong in the other mode.

| Variable | For |
|---|---|
| `--m-page`, `--m-panel`, `--m-raised` | Backgrounds, from the page up. |
| `--m-line`, `--m-row-line` | Lines between parts, and between a table's rows. |
| `--m-hover`, `--m-selected` | A row under the pointer, and a picked one. |
| `--m-field` | A field's background. |
| `--m-text`, `--m-link` | Text and links. |
| `--m-success-text`, `--m-warning-text`, `--m-error-text` | Coloured text that reads on the page. |
| `--m-diff-add`, `--m-diff-del` | Diff addition and deletion line backgrounds. |
| `--m-diff-add-text`, `--m-diff-del-text` | Diff addition and deletion text colours. |
| `--m-font`, `--m-mono` | The two font families. |
| `--m-text-3xs`, `--m-text-2xs`, `--m-text-xs`, `--m-text-sm`, `--m-text-base` | Text sizes. `--m-text-xs` is the page's own. |
| `--m-scale` | The researcher's text size, 1 by default. `rem` follows it already. |
| `--m-highlight-1` to `--m-highlight-8` | The highlight colours. |
| `--m-critical`, `--m-high`, `--m-medium`, `--m-low`, `--m-informational` | The severity colours. |
| `--m-on-critical`, `--m-on-high`, `--m-on-medium`, `--m-on-low`, `--m-on-informational` | Text on them. |
| `--m-<ramp>-50`, `--m-<ramp>-100` to `--m-<ramp>-900` | The theme's colours, the same in both modes. A ramp is `primary`, `secondary`, `tertiary`, `success`, `warning`, `error` or `surface`. |

`<html>` has `data-m-theme="light"` or `"dark"`, for a rule that needs to know. With `"styles": false` only that and `marasi.ui.theme` are left.
