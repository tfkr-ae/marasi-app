# Checkpoint's Items and Rules views are menu contexts

Compass and Workshop run their code on ⌘↩ and focus their editor on ⌘E. Checkpoint shows held items and its rules in one page, behind an Items | Rules switch, and all its actions shared the `checkpoint` context, so a key could do only one thing on the page. Forward and Edit Intercepted Item took ⌘↩ and ⌘E, which pushed Update Rules and Edit Rules to ⌘⇧R and ⌘⇧E.

Each view is now its own menu context: `checkpoint.item` and `checkpoint.rules`. Each overlaps `checkpoint`, which keeps the dock's actions (previous and next item, Forward n and Drop n, Stream intercept, the sidebar, Toggle Rules, logs), so they work in either view. The page reports the open view as `state.checkpointView`. In Rules, ⌘↩ applies the rules and ⌘E focuses their editor, as on Compass. In Items, the same keys forward and edit the selected item. The selected item's actions don't run in Rules, which doesn't show it. ⌘K lists the page's actions and the open view's.

The cost is that Edit Rules has no key from the Items view: ⌘P switches to Rules, then ⌘E. We judged one meaning per key per view, shared with Compass, worth that extra step.

The actions keep their `checkpoint.<slug>` ids (`pageActions`' `idContext`), so saved overrides still apply, and an id's prefix no longer always names its context. The Rules menu group is gone, because its two actions are now the whole Rules view and stay loose, as on Compass. A saved letter for `checkpoint.rules` is kept but unused. The Items view's item actions form a new group, Selected item (S). Held items (I) keeps the dock's actions.

No other page needed this. Ledger, Armory and the Messages modal already split by drawer or tab. Launchpad's compare mode and Logbook's record view don't have actions pushed to ⇧ by another view.
