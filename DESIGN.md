---
name: Marasi App
description: A square-edged, dense workspace for testing web and API security by hand.
colors:
  anchor-red: "#cf595b"
  anchor-red-pale: "#f3d6d6"
  anchor-red-light: "#dd8b8c"
  anchor-red-dark: "#ba5052"
  anchor-red-deep: "#9b4344"
  sand: "#c2b280"
  sand-pale: "#f0ecdf"
  sand-light: "#d4c9a6"
  sand-deep: "#928660"
  slate-white: "#ffffff"
  slate-mist: "#f5f6f7"
  slate-fog: "#eceef0"
  slate-line: "#dcdfe3"
  slate-mid: "#6d7177"
  slate: "#2f343c"
  slate-line-dark: "#2a2f36"
  slate-raised: "#23272d"
  slate-panel: "#1c1f24"
  slate-night: "#17191d"
  success: "#85be4d"
  success-deep: "#648f3a"
  warning: "#ebe280"
  warning-light: "#f1eba6"
  warning-text: "#8d884d"
  error: "#ff6f61"
  error-deep: "#bf5349"
typography:
  headline:
    fontFamily: "system-ui"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.5
  title:
    fontFamily: "system-ui"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.43
  control:
    fontFamily: "system-ui"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  body:
    fontFamily: "system-ui"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.33
  label:
    fontFamily: "system-ui"
    fontSize: "0.6875rem"
    fontWeight: 600
  micro:
    fontFamily: "system-ui"
    fontSize: "0.625rem"
    fontWeight: 600
  data:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: "0.6875rem"
    fontWeight: 400
  code:
    fontFamily: "monospace"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  none: "0px"
  full: "9999px"
spacing:
  "0.5": "0.125rem"
  "1": "0.25rem"
  "1.5": "0.375rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
components:
  button-primary-light:
    backgroundColor: "rgb(207 89 91 / 0.2)"
    textColor: "#000000"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "0.375rem 0.75rem"
    height: "2rem"
  button-primary-light-hover:
    backgroundColor: "{colors.anchor-red-pale}"
  button-primary-dark:
    backgroundColor: "{colors.anchor-red}"
    textColor: "#000000"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "0.375rem 0.75rem"
    height: "2rem"
  button-neutral-light:
    backgroundColor: "rgb(47 52 60 / 0.2)"
    textColor: "#000000"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "0.375rem 0.75rem"
  button-neutral-dark:
    backgroundColor: "{colors.slate-white}"
    textColor: "{colors.slate-night}"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "0.375rem 0.75rem"
  button-tertiary-light:
    backgroundColor: "rgb(194 178 128 / 0.2)"
    textColor: "#000000"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "0.375rem 0.75rem"
  button-tertiary-light-hover:
    backgroundColor: "{colors.sand-pale}"
  button-tertiary-dark:
    backgroundColor: "{colors.sand}"
    textColor: "#000000"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "0.375rem 0.75rem"
  rail-tile:
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0.625rem 0.375rem"
    width: "4.75rem"
  rail-tile-selected:
    backgroundColor: "{colors.anchor-red}"
    textColor: "#000000"
  search-field:
    backgroundColor: "rgb(47 52 60 / 0.1)"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "0 0.625rem"
    height: "2rem"
  segmented-control:
    backgroundColor: "{colors.slate-white}"
    typography: "{typography.micro}"
    rounded: "{rounded.none}"
    padding: "0 0.375rem"
    height: "1.375rem"
  segmented-control-selected:
    backgroundColor: "{colors.slate-fog}"
    textColor: "{colors.anchor-red}"
  table-header:
    backgroundColor: "{colors.slate-mist}"
    typography: "{typography.label}"
    height: "1.5rem"
  table-row:
    typography: "{typography.data}"
    height: "1.375rem"
  table-row-selected:
    backgroundColor: "rgb(207 89 91 / 0.25)"
  figure-card:
    backgroundColor: "{colors.slate-mist}"
    textColor: "{colors.slate-night}"
    rounded: "{rounded.none}"
    padding: "0.75rem"
  figure-card-dark:
    backgroundColor: "{colors.slate-panel}"
    textColor: "{colors.slate-white}"
  key-badge:
    backgroundColor: "{colors.slate-mist}"
    textColor: "{colors.slate-night}"
    rounded: "{rounded.none}"
    padding: "0 0.375rem"
    height: "1.5rem"
---

# Design System: Marasi App

## Overview

**Creative North Star: "The Working Dockyard"**

Marasi (مراسي) means dockyards, and the interface works like one. Traffic comes in, is inspected, is worked on and is sent back out. Everything has a berth: the rail names the yards, the docks hold the lists, and the workspace holds the job in hand. Edges are hard, materials are plain and labels are short.

The surface stays quiet so the traffic can be loud. Slate and white carry almost the whole screen. Anchor Red marks where you are and what you can do. The other colours each report a fact, such as a status, a severity or a highlight. Density is a feature: 11px rows, 22px tall, let a researcher read a session at a glance.

It rejects four looks. It is not hacker cliché, with neon on black, glitch effects or terminal cosplay. It is not a soft SaaS dashboard of rounded floating cards, gradients and empty padding. It does not take on an AI product look, least of all around agent work. And it is not a legacy enterprise tool of grey bevels, nested tab rows and unlabelled icons.

**Key Characteristics:**

- Square edges everywhere; only dots and switches are round.
- Flat, tonal surfaces split by 1px lines.
- One accent, Anchor Red, for location, selection and action.
- System type for the interface, monospace for captured data.
- Dense by default, and scaled as a whole by Text size.
- Light and dark modes are equals, each with its own button treatment.

## Colors

A cool slate ground with one worn red accent, a sand companion, and signal colours that only report facts.

The tokens come from the `tfkrTheme` ramps in `frontend/tfkr-theme.js`, as `--color-<name>-<50…900>` RGB triplets. In code, use those names (`primary`, `tertiary`, `surface`, `success`, `warning`, `error`), not the descriptive names here. The frontmatter lists theme colours only. Washes are those colours at an alpha, and severity, highlight and menu-group colours come from Tailwind's palette.

### Primary

- **Anchor Red** (#cf595b, `primary-500`): the selected rail tile, the active tab's underline, the selected row's outline, the picked segment, the search field's focus line and the resize line. In dark mode it fills primary buttons.
- **Anchor Red Wash** (rgb(207 89 91 / 0.2)): a primary button at rest in light mode, and picked items in menus. Selected Ledger rows use it at 25%.
- **Anchor Red Pale** (#f3d6d6, `primary-200`): a primary button's hover in light mode.
- **Anchor Red Dark and Light** (#ba5052 and #dd8b8c, `primary-600` and `primary-400`): page headings in the Marasi menu, in light and dark mode.
- **Anchor Red Deep** (#9b4344, `primary-700`): the border and icon square of Home's Pairs card.

### Tertiary

- **Sand** (#c2b280, `tertiary-500`): test cases, the Marasi menu's own section and Home's bars for 3xx responses. In dark mode it fills tertiary buttons.
- **Sand Deep** (#928660, `tertiary-700`): Sand as text on a light surface, such as the POST method.
- **Sand Pale and Sand Wash** (#f0ecdf and rgb(194 178 128 / 0.2)): a tertiary button's hover and rest in light mode.

The theme's `secondary` ramp is a near-white ivory. Only Home's Armory runs card and some message tags use it; it is not a second accent.

### Neutral

| Role | Light | Dark |
|---|---|---|
| Page, toolbars, Marasi menu | Slate White #ffffff | Slate Night #17191d |
| Cards, table headers, strips, toolbar and row menus | Slate Mist #f5f6f7 | Slate Panel #1c1f24 |
| Modals, dock menus | Slate White #ffffff | Slate Panel #1c1f24 |
| Picked or active neutral item | Slate Fog #eceef0 | Slate Raised #23272d |
| Divider | Slate Line #dcdfe3 | Slate Line Dark #2a2f36 |

- **Slate** (#2f343c, `surface-500`): the source of the washes. Search fields and segment tracks use it at 10%, hovers at 15%, and dock dividers at 30%.
- **Slate Mid** (#6d7177, `surface-400`): the dot for something idle or stopped.
- **Quiet text** is the inherited colour dimmed to about 50–70%, never a separate grey.

### Signals

- **Success** (#85be4d): 2xx, in scope, connected, live. Deep (#648f3a) is used for text such as the Logbook's Ready, and Home's Scope card.
- **Warning** (#ebe280): 3xx, PUT and PATCH, reconnecting, incomplete. As text on light surfaces it is #8d884d; on dark, #ebe280 or #f1eba6.
- **Error** (#ff6f61): 4xx and 5xx, DELETE, failure. Home's status bars differ: 3xx is Sand and 4xx is Warning. Deep (#bf5349) marks urgent Pending cards.
- **Severity**, in the Logbook: Critical #dc2626, High #f97316, Medium #eab308 with black text, Low #3b82f6, Informational #22c55e. Badges name the severity; a square mark stands in where a badge would crowd the row. Home's findings bars use the theme's signal colours instead.
- **Highlights** are eight colours the researcher can change, in Settings. A highlighted row has a 3px stripe and a light tint.
- **Menu groups** in the Marasi menu each have a tinted tile and count, at 15% of a Tailwind hue. That palette belongs to the menu alone.

### Named Rules

**The One Red Rule.** Anchor Red means "you are here", "this is picked" or "this acts". It never decorates, and it never means failure: that is Error.

**The Two-Mode Button Rule.** An action button is a wash in light mode and a solid fill in dark mode. Take its variant from `primaryVariant`, `tertiaryVariant` or `neutralVariant` in `frontend/src/lib/launchpad/format.js`. Never write one by hand.

**The Second Signal Rule.** Colour never carries meaning alone. Pair it with the code, the word, a count or a position.

## Typography

**Interface Font:** system-ui, the platform's own font.
**Data Font:** ui-monospace (with SFMono-Regular, Menlo, Monaco and Consolas), for anything captured or typed as code. Code editors use the browser's `monospace`.

The app has no display type. Weight and position make the hierarchy, not size: almost everything sits between 10px and 16px.

### Hierarchy

- **Headline** (700, 1rem, 1.5): page and modal titles, and Home's figures.
- **Title** (700, 0.875rem, 1.43): section headings and dock titles.
- **Control** (400, 0.875rem, 1.43): toolbar items and standard small buttons. Buttons in tight bars drop to Body size.
- **Body** (400, 0.75rem, 1.33): body text, menus, fields, toasts and record text.
- **Label** (600, 0.6875rem): rail labels, table headers and metadata. Metadata is usually regular weight and dimmed.
- **Micro** (600, 0.625rem): counts, badges and group labels. Pane titles and segments set it in uppercase with wide tracking.
- **Data** (400, 0.6875rem, monospace): table rows, paths, ids and log lines.
- **Code** (400, 0.6875rem, 1.4, monospace): requests, responses and scripts.

The Marasi menu is larger on purpose (0.875rem rows, 0.75rem descriptions), so it reads at a glance. Don't copy its sizes elsewhere.

### Named Rules

**The Whole-Scale Rule.** Write every text size in rem. Text size (0.9, 1, 1.125 or 1.25) and the phone's own setting scale the root, and everything must follow. `textSizeRem.test.js` fails on px.

**The Mono Means Captured Rule.** Monospace marks data: traffic, ids, patterns, code. Interface copy stays in the system font.

## Layout

A fixed frame around one working page:

- **App rail:** 4.75rem wide on a desktop, 3rem on a tablet. Home is first, pages follow in the researcher's order, and Connections, the colour scheme and Settings stay at the bottom.
- **Dock:** the page's sidebar, 320px when it opens. It drags to 520–640px depending on the page, and collapses to a 44px strip.
- **Workspace:** a toolbar at least 2.75rem tall, then the table, editor or record, edge to edge. Toolbar items are full-height cells split by 1px lines.
- **Drawer:** a resizable pane under the table, with request and response side by side.

Home, Settings and records use 1rem page padding. Home's cards sit in two columns, or four from 80rem, with 0.75rem gaps. Tables, editors and docks run to the pane's edge.

Spacing is tight and steps by 2–4px: 0.25rem and 0.5rem inside a control group, 0.75rem inside docks and cards, 1rem around a page. Controls are 2rem tall in toolbars and docks, 1.75rem in tight bars.

**40rem is the one structural breakpoint.** Below it, on a phone, the rail becomes a bottom bar, side-by-side panes become tabs and settings rows stack. On phones and tablets, modals and drawers become full-screen sheets at any width, and dock controls grow to 2.25–2.5rem.

### Named Rules

**The Rows Stay Put Rule.** New data never moves a row under the researcher, and a table never scrolls sideways. Columns hide in rank order instead.

## Elevation & Depth

Flat by default. Depth is tonal: each surface sits one Slate step from the one behind it, with a 1px line between them. Panes, cards, buttons and toolbars cast no shadow. Only things that float over the page do, and modals and drawers lose it when they become full-screen sheets on phones and tablets.

### Shadow Vocabulary

- **Small float** (`0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)`): a column header being moved, and small notes and buttons over a pane.
- **Panel** (`0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)`): toolbar and dock menus, popovers, slide-over sidebars and most modals.
- **Top layer** (`0 25px 50px -12px rgb(0 0 0 / 0.25)`): the Marasi menu, row menus, the record modal and the phone's More sheet.

The Marasi menu's backdrop is black at 45% with a 2px blur. In light mode a modal's backdrop is a faint slate tint at 12%, so the page stays readable behind it.

### Named Rules

**The Floats Only Rule.** If it isn't floating over the page, it has no shadow.

## Shapes

Square. Every corner is 0px: buttons, badges, fields, cards, modals, key badges and scrollbar thumbs. The theme pins Skeleton's radius tokens to 0px and `squareEdges.test.js` enforces it.

Two round forms remain. A status dot of at most 1rem is round, and so is a switch.

Lines do the structural work:

- **1px** splits panes, rows and toolbar cells. Under a table header the line is Anchor Red.
- **2px** in Anchor Red marks the active tab, a focused search field, a drop position and a resize edge.
- **3–4px** on a row's or card's left edge carries its colour: a highlight, the selected list item, or a Home card's subject. Larger work modals, such as Keybindings, Messages and the record editor, carry a 4px line along the top.

Icons are Lucide outlines, 11–16px beside text and 20px in the bottom bar.

## Components

### Buttons

Compact, square and borderless; the fill is the whole button.

- **Shape:** 0px corners, no border or ring, 0.375rem by 0.75rem padding, usually 2rem tall.
- **Primary:** Anchor Red Wash with black text in light mode; solid Anchor Red with black text in dark.
- **Neutral:** Slate Wash with black text in light mode; solid white with Slate Night text in dark. For Cancel and project actions.
- **Tertiary:** Sand, for test cases only.
- **Hover:** in light mode, the ramp's 200 step for Primary and Tertiary. In dark mode and for Neutral, 15% brighter. Tints apply only where a pointer can hover.
- **Active:** scales to 95% and darkens by 10%. **Disabled:** 50% opacity and a not-allowed cursor.
- **Exception:** success and error variants exist only for Include and Exclude in Compass's rule modal.

### Icon Buttons

Quiet until needed. In a dock they are 1.75rem square (2.25rem on phones and tablets) at 60% opacity, with a 15% slate tint on hover. A pressed toggle turns Anchor Red on a 12% red tint. Every one has a label for screen readers and a tooltip.

### Segmented Controls

A choice of a few options in one 1px frame, in uppercase micro type with wide tracking. The picked option has a Slate Fog fill (Slate Raised in dark) and Anchor Red text; the others sit at 50%. Heights are 1.375rem in a pane's bar, 2rem in a toolbar and 2.25rem in a form. Dock filters are larger, 1.75rem tall on a slate track, and fill the picked option as a primary button.

### Badges and Marks

- **Severity badge:** solid severity colour, bold text, square.
- **Neutral badge:** Slate Fog or Slate Raised, micro type, often led by a status dot.
- **Count:** a number beside a title, dimmed, with no container.
- **Key badge:** 1.5rem tall, Slate Mist with a 1px line, medium weight; Slate Raised in dark. Phones and tablets hide it.

### Cards

Cards are for summaries, mainly on Home and in the Logbook, and for the pairs and records placed on a drawing. Home's are Slate Mist (Slate Panel in dark) with a hairline inset ring and 0.5–0.75rem padding. Working pages use panes, not cards.

Home's figures are the signature form: a 4px left edge and a 2rem icon square in the same 700 shade, a dimmed label, a bold value and an arrow. The whole card is the button. It tints on hover and opens the page that lists what it counts.

### Inputs and Fields

Filled, not outlined. A field is a 2rem slate wash with no border; its search icon and placeholder are dimmed. Focus draws a 2px Anchor Red line along the bottom of a dock's search field, and of any field with `field-focus`. Errors show in Error-coloured text beside or under the field, and in a pattern field the wrong part is underlined.

### Navigation

- **App rail:** an outline icon over a semibold 11px label. The selected tile fills edge to edge with Anchor Red and turns its text black. Counts and dots sit on the icon.
- **Tabs:** plain text; the active one is bold with a 2px Anchor Red underline.
- **Bottom bar:** Home, four pages, Connections and More, on a phone. Icons only, each with its name for screen readers.

### Tables

The core of the app. Rows are 1.375rem tall in 11px monospace, split by faint lines. The header is sticky, semibold and in the system font, over an Anchor Red line. A selected row has a 25% red tint, and the focused one also has a 1px red outline. Status and method take their signal colour; time, size and protocol are dimmed.

### Marasi Menu

The signature component, opened with ⌘K: a 40rem square dialog with a search field, then the page's groups under a red heading and Marasi's own under a sand one. Each row has a tinted icon tile, a name, a description, a count and its key. The footer explains the highlighted row. A thin rule fades out beside each heading.

### Editors

Requests and responses sit in CodeMirror with GitHub Light or One Dark, edge to edge, with compact gutters. The pane's bar holds its title, size and tools. Hidden headers leave a visible "1 header hidden · show" line.

### Toasts

24rem wide, body size, bottom right. Neutral is a light surface in both modes and reports ordinary results. Success, warning and error fill with their colour. Confirmations last 3 seconds; warnings, errors and toasts with a button last 6.

### Motion

Motion explains a change of place and nothing else. Buttons ease over 150ms (`cubic-bezier(0.4, 0, 0.2, 1)`), column widths settle over 140ms (`ease-out`), and phone panes and sheets slide over about 220–300ms (`cubic-bezier(0.22, 1, 0.36, 1)`). Drags follow the pointer with no easing.

## Do's and Don'ts

### Do:

- **Do** keep every corner at 0px, except status dots up to 1rem and switches.
- **Do** take button variants from `frontend/src/lib/launchpad/format.js`, and check both modes.
- **Do** use Anchor Red (#cf595b) only for location, selection and action.
- **Do** pair every signal colour with a code, word, count or position.
- **Do** use #8d884d for warning text on light surfaces.
- **Do** put captured data in monospace at 0.6875rem, and interface copy in the system font.
- **Do** separate panes with 1px lines and one Slate step.
- **Do** size text in rem and test at every Text size.
- **Do** write labels, toasts and empty states in the fewest words that carry the fact.

### Don't:

- **Don't** look like a hacker cliché: no neon green on black, glitch or matrix effects, skulls or terminal cosplay.
- **Don't** look like a soft SaaS dashboard: no rounded cards, resting shadows, gradient fills, oversized numbers or empty padding.
- **Don't** give agent features an AI product look: no purple gradients, sparkles or glowing chat panels. Agent work appears as ordinary traffic, entries and records.
- **Don't** look like a legacy enterprise tool: no grey bevels, nested tab rows or toolbars of unlabelled icons.
- **Don't** add a border, ring, shadow or hover class to an action button.
- **Don't** use #ebe280 as text on a light surface; it is unreadable.
- **Don't** use Anchor Red for errors or Error (#ff6f61) for selection.
- **Don't** copy the Marasi menu's type sizes or group colours anywhere else.
- **Don't** dim text with an opacity layer on phones; use the `text-dim-*` classes.
