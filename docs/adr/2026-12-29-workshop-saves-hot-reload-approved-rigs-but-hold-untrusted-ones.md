# Workshop saves hot-reload approved rigs and hold untrusted ones

Saving a rig in Workshop (`⌘S`) sends `POST /rigs?replace=true&approve=true` (marking the version `development: true`) and immediately records this device's interface approval for the saved HTML—but only when the rig is already approved in the project or was just created in Workshop. If a researcher opens an `untrusted` rig (such as one from a shared `.marasi` project) in Workshop to inspect or edit it, saving sends `await_approval=true` instead so no Lua or HTML runs until the researcher explicitly approves it.

**Considered options:**

- **Auto-approve every save in Workshop, including untrusted rigs.** Rejected because editing a comment or formatting a file while inspecting a foreign rig would silently approve and execute untrusted third-party code.
- **Prompt for approval on every save, or whenever a permission changes.** Rejected because authoring inside Workshop has the same intent as `marasi rig push --watch` (see `marasi docs/adr/2026-12-28-development-pushes-skip-approval.md`): the researcher just typed the change themselves, and repeated prompts break the edit-reload loop.

**Consequences:**

- Creating a new rig or iterating on an approved rig in Workshop has zero approval friction for both Lua and the Rig interface, even when adding a permission.
- Workshop can safely inspect and edit `untrusted` and `error` rigs through `GET /rigs/{id}/files` without allocating a Lua VM or serving runnable assets.
