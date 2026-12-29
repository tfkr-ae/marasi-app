# Interface approval is kept per device, by HTML hash and permissions

Marasi's approval says an extension's Lua may run on the instance's machine. It says nothing about running the extension's JavaScript on another device connected to that service. So each device keeps its own approval of an extension interface. Approving an extension in the app covers both in one prompt; one approved elsewhere, from the CLI or another device, asks once when its interface is first opened here.

The approval is for a hash of the HTML the app received together with the granted permissions. Each also keeps whether the prompt said "Starts with the project". That never makes an interface ask: one whose approval didn't say so runs when it is visited, and starts by itself only once its switch on the Extensions page is turned on, or a prompt that says so is approved. The approval holds across projects and connections, and is never stored in a project or on the service.

`marasi extension push --watch` changes the HTML on every save. Marasi marks an extension whose current version came from a watched push (`development`). The first opening on a device still asks; later watched versions then run without asking, unless they add a permission. The app shows a Development badge meanwhile, and a normal install or update clears the mark.

**Considered options:**

- **No second approval, relying on the sandbox.** Rejected because a remote service could then run new code in the app without anyone being asked.
- **Remembering the package digest.** Rejected because the digest covers the Lua files, which the control API doesn't return, so the app can't check it. A service could send other HTML under an approved digest.
- **Letting changes run until the project closes**, chosen in the prompt. Rejected because Marasi already knows which versions were pushed by a watch, so nobody has to choose.

**Consequences:**

- A service can claim `development` falsely, but only gains by it for an extension already approved on that device, with no new permission, and under a visible badge.
- A version can change its rail label without a question too, even to the name of one of the app's pages. So wherever there is room, the app names the extension beside it.
- A Lua-only update asks for nothing on the device: the HTML and permissions are the same.
