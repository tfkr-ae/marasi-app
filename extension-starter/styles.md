# Styles for an extension interface

Every interface gets these classes and CSS variables from Marasi App, unless its manifest says `"styles": false`. They look like the app's own pages, and follow light and dark, text size and the researcher's highlight colours by themselves.

They are in a CSS layer, so any rule of yours wins. Plain elements (`body`, headings, links, `code`) are styled too. The test in `frontend/interfaceTheme.test.js` keeps this list complete.

## Layout

| Class | For |
|---|---|
| `m-page` | The whole page, usually on `body` or your root element. It fills the screen and holds an `m-toolbar`, `m-tabs` and `m-panes` under each other. Give what wraps it a height. |
| `m-toolbar` | The bar at the top: an `h1`, then its controls. |
| `m-grow` | Takes the room there is, so what follows sits at the end. |
| `m-panes` | Panes side by side. On a narrow screen they go under each other. |
| `m-pane` | One pane, holding `m-pane-head` and `m-pane-body`. |
| `m-pane-head` | A pane's title line. |
| `m-pane-body` | The part of a pane that scrolls. |
| `m-pad` | Room around text and fields. A table needs none. |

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
| `m-btn-primary` | With `m-btn`: the page's main action. |
| `m-btn-tertiary` | With `m-btn`: test cases only. |
| `m-icon-btn` | A square button with only an icon. Give it an `aria-label`. `aria-pressed="true"` shows it as on. |
| `m-segments` | Around a few buttons, one of which is chosen with `aria-checked="true"` or `aria-pressed="true"`. |

## Fields

| Class | For |
|---|---|
| `m-field` | Around a label and its field. On a narrow screen the label goes above. |
| `m-input` | A text input. |
| `m-select` | A `select`. |
| `m-textarea` | A `textarea`. |
| `m-checkbox` | An `input type="checkbox"`. |
| `m-switch` | An `input type="checkbox"` that turns something on at once. Add `role="switch"`. |

The sandbox lets no form submit. Handle the button's click, and Enter in the field.

## Tables and tabs

| Class | For |
|---|---|
| `m-table` | A `table` of dense rows, whose heading stays in view. `aria-selected="true"` on a `tr` picks it. |
| `m-num` | A `th` or `td` in it that holds a number. |
| `m-tabs` | Around buttons with `role="tab"`. `aria-selected="true"` is the open one. |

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

A touch screen gets taller buttons, fields, tabs and table rows, and no flash on a tap. Tabs that don't fit scroll sideways. A narrow screen stacks `m-panes` and `m-field`. To show one pane at a time instead, hide the others while `marasi.ui.theme.compact` is true.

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
| `--m-font`, `--m-mono` | The two font families. |
| `--m-text-3xs`, `--m-text-2xs`, `--m-text-xs`, `--m-text-sm`, `--m-text-base` | Text sizes. `--m-text-xs` is the page's own. |
| `--m-scale` | The researcher's text size, 1 by default. `rem` follows it already. |
| `--m-highlight-1` to `--m-highlight-8` | The highlight colours. |
| `--m-critical`, `--m-high`, `--m-medium`, `--m-low`, `--m-informational` | The severity colours. |
| `--m-on-critical`, `--m-on-high`, `--m-on-medium`, `--m-on-low`, `--m-on-informational` | Text on them. |
| `--m-<ramp>-50`, `--m-<ramp>-100` to `--m-<ramp>-900` | The theme's colours, the same in both modes. A ramp is `primary`, `secondary`, `tertiary`, `success`, `warning`, `error` or `surface`. |

`<html>` has `data-m-theme="light"` or `"dark"`, for a rule that needs to know. With `"styles": false` only that and `marasi.ui.theme` are left.
