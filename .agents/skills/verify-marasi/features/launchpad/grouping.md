# Launchpad: grouping

The dock's `Group` button (`.lp-group-trigger`) opens `.dock-tool-menu`, radio items `.dock-tool-option` in two sections: **Launchpads** `Flat` or `Host`, and **Entries** `Entry order`, `Status`, `URL context` or `Length`. The choices persist app-wide (`workspace_layout.launchpad_dock`), so a recipe ends by restoring Flat and Entry order. The menu stays open after a pick: pick both axes in one visit, then send `escape`. Doctor doesn't notice an open dock menu, and clicking the trigger again closes it. `⌘K` has `Group Launchpads by Host`, `Group by Status` (`⌘⇧G`), `Entry Order`, `Group by URL Context` and `Group by Length`.

- **Host.** Launchpads sit under their primary host (`.lp-host-row`), `No host` last. A group whose launchpads also hit other hosts appends `+ N more` (`.lp-host-extra`), such a launchpad row shows a globe (`.lp-multi-host`), and an entry for another host carries a chip (`.lp-entry-host`). Earlier entries hidden by the window get `.lp-more-hosts` (needs more than 10 entries; from source, not driven). On a Marasi without host summaries `Host` is disabled with `Marasi needs an update`.
- **URL context.** A compact path tree of `.lp-group` folders (`/api/v1/users/{int}`), with a folder per host only when a launchpad hits more than one; entry chips go away.
- **Status and Length.** `.lp-group` folders per status or per size tier. Each launchpad has its own, so scope `hasText` when two launchpads are open.

Any entry grouping refuses reordering: the entry menu and the drag pill read `Grouped by status`, `Grouped by URL context` or `Grouped by length`. Host grouping alone doesn't. `[data-launchpad]:nth-child(k)` counts within one host group, not the whole tree.

With Flat and Entry order, `Multi` closed (`Collapse all`), HTTPS off, and entries `/api/v1/users/1` and `/api/v1/users/2` to `127.0.0.1:18099` and `/other` to `localhost:18099` (an origin that answers both):

```json
{"name":"grouping","steps":[
 {"click":".lp-group-trigger"},{"click":".dock-tool-option","hasText":"Host"},{"key":"escape"},
 {"waitSelector":".lp-host-row","hasText":"127.0.0.1:18099"},{"waitSelector":".lp-host-extra"},{"waitSelector":".lp-multi-host"},
 {"click":"[aria-label=\"Expand Multi\"]"},{"waitSelector":".lp-entry-host","hasText":"localhost:18099"},
 {"click":".lp-group-trigger"},{"click":".dock-tool-option","hasText":"URL context"},{"key":"escape"},
 {"waitNoSelector":".lp-entry-host"},{"waitSelector":".lp-group","hasText":"localhost:18099"},
 {"click":".lp-group","hasText":"127.0.0.1:18099"},{"waitSelector":".lp-group","hasText":"/api/v1/users/{int}"},
 {"click":".lp-group","hasText":"localhost:18099"},{"click":".lp-group","hasText":"/other"},{"click":".lp-entry","hasText":"/other","button":"right"},{"waitSelector":"[title=\"Grouped by URL context\"]"},{"key":"escape"},
 {"click":".lp-group-trigger"},{"click":".dock-tool-option","hasText":"Flat"},{"click":".dock-tool-option","hasText":"Entry order"},{"key":"escape"},
 {"waitNoSelector":".lp-host-row"},{"waitNoSelector":".lp-group"}]}
```
