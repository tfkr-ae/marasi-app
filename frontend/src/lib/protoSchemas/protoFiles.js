// Reading the files the add pane is given, in the shapes POST /proto/schema
// takes: .proto files as { path, content } text, a descriptor set as base64.
//
// A .proto file's path is what other files import it by, so a file from a
// picked or dropped folder keeps its path inside that folder (the folder's
// own name dropped), and a loose file is just its name.

const PROTO = /\.proto$/i;

/**
 * The path a chosen file is sent with: a dropped file's `path`, a picked
 * file's path inside the folder it was picked with, or its name.
 */
export function protoPath(file) {
  if (file.path) return file.path;
  const path = file.webkitRelativePath || "";
  const slash = path.indexOf("/");
  return slash >= 0 ? path.slice(slash + 1) : file.name;
}

/**
 * The .proto files of a picked FileList (or array of files), as
 * [{ path, content }]. Other files in a picked folder are left out.
 */
export async function readProtoFiles(files) {
  const list = [...files].map((file) => ({ file, path: protoPath(file) }));
  const protos = list.filter(({ path }) => PROTO.test(path));
  return Promise.all(protos.map(async ({ file, path }) => ({ path, content: await file.text() })));
}

/** A file's bytes as base64. */
export async function readBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

/**
 * The files of a drop, with folders walked: each as a File carrying `path`,
 * its path inside the dropped folder (the folder's own name dropped).
 * Falls back to the plain file list where entries aren't offered.
 */
export async function droppedFiles(dataTransfer) {
  const entries = [...(dataTransfer.items ?? [])].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...(dataTransfer.files ?? [])];
  const out = [];
  async function walk(entry, prefix) {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      out.push(Object.assign(file, { path: prefix + file.name }));
      return;
    }
    const reader = entry.createReader();
    // readEntries answers in batches until it answers none.
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await walk(child, entry === top ? prefix : `${prefix}${entry.name}/`);
    }
  }
  let top = null;
  for (const entry of entries) {
    top = entry;
    await walk(entry, "");
  }
  return out;
}
