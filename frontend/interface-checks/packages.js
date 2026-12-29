// Puts an extension of extensions/ together as a package folder: its page has
// each file of web/parts/ (or web/attacks/) in it, in name order, since an
// interface is one HTML file. Run it to build them for a real app:
//
//   node frontend/interface-checks/packages.js DIR
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXTENSIONS = fileURLToPath(new URL("./extensions", import.meta.url));

/** Writes a package folder at `dir` from `files`, `{path: text}`. */
export function writePackage(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

/** Writes the package folder of extensions/`name` at `dir`. */
export function buildPackage(name, dir) {
  const read = (...parts) => fs.readFileSync(path.join(EXTENSIONS, name, ...parts), "utf8");
  const pieces = ["parts", "attacks"].flatMap((folder) => {
    const from = path.join(EXTENSIONS, name, "web", folder);
    return fs.existsSync(from) ? fs.readdirSync(from).sort().map((file) => read("web", folder, file)) : [];
  });
  return writePackage(dir, {
    "manifest.json": read("manifest.json"),
    "routes.lua": read("routes.lua"),
    "assets/web/index.html": read("web", "page.html").replace("<!-- parts -->", () => pieces.join("\n")),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [to] = process.argv.slice(2);
  if (!to) throw new Error("Usage: node packages.js DIR");
  for (const name of fs.readdirSync(EXTENSIONS)) console.log(buildPackage(name, path.join(to, name)));
}
