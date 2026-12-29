# My Rig

A starter for a Marasi rig with a page of its own in Marasi App, in Svelte. It needs Node 22.12 or newer and the `marasi` CLI.

## Start

Copy this folder, then change `id` and `name` in `manifest.json`, and the name in `index.html` and `src/App.svelte`.

```sh
npm ci
npm run build
```

Open a project in Marasi. Then run each of these in a terminal of its own:

```sh
npm run dev                # builds at every save
marasi rig push --watch    # puts every build into the open project
```

Starting the watch approves the rig, so watch only code you trust. Its tile is now on the app rail (and live-previewed in **Workshop → Rigs**). The app asks before it first opens on a device.

## What is here

| | |
|---|---|
| `manifest.json` | The name, permissions and rail tile |
| `routes.lua` | Lua that the page calls with `marasi.call` |
| `src/` | The page |
| `assets/web/index.html` | The page as built, one file with everything in it |
| `marasi.d.ts` | Types of `window.marasi`, for your editor and `npm run check` |
| `styles.md` | The classes and variables that look like the app |

`src/`, `node_modules/` and the rest stay out of the package. `npm run build && marasi rig pack` makes a `.marasi-rig` archive to share.

[The guide](https://github.com/tfkr-ae/marasi-app/blob/main/skills/marasi-rig-ui/references/guide.md) covers the manifest, permissions and what an interface can't do. For newer types and classes, copy `marasi.d.ts` and `styles.md` from [the skill's references](https://github.com/tfkr-ae/marasi-app/tree/main/skills/marasi-rig-ui/references).
