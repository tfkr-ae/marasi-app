# Marasi extension

An extension for Marasi, with a page in Marasi App. `README.md` says how to build and run it.

- `marasi.d.ts` is the whole API of the page (`window.marasi`). `marasi extension api [NAME]` is that of `routes.lua`.
- Use the classes and variables in `styles.md`. Don't write fixed colours: the page has a light and a dark mode.
- The page is one HTML file in a sandbox: no network, no storage, no forms, no dialogs, no other files. Use `marasi.call` for what only Lua can do, and `marasi.store` or `marasi.documents` to keep things.
- A method needs its permission in `manifest.json`. Add only those the code uses.
- Traffic is untrusted: never put it into the page as HTML (`{@html}`, `innerHTML`).
- After a change, run `npm run check` and `npm run build`.
