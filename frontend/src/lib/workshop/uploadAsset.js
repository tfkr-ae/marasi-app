// Shared helper for uploading a picked file into a Rig's `assets/` folder:
// decodes plain text web assets cleanly as UTF-8 strings when safe, and stores
// binary files (images, fonts, wasm, anything with NUL bytes) as base64 objects.
import { encodeBase64Bytes } from "../service/bytes.js";

const TEXT_ASSET_EXT = /\.(?:html?|css|m?js|cjs|json|txt|md|xml|csv)$/i;

function sanitizeAssetFilename(name) {
  return String(name ?? "asset")
    .replaceAll("\\", "/")
    .split("/")
    .pop()
    .replace(/\0/g, "")
    .trim() || "asset";
}

function hasNullByte(bytes) {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

/**
 * Reads a browser `File` object and adds it under `assets/<filename>` in
 * `rigsStore` for `rigId`, choosing text vs base64 binary representation.
 */
export async function importPickedAsset(rigsStore, rigId, file) {
  const filename = sanitizeAssetFilename(file.name);
  const path = `assets/${filename}`;
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (TEXT_ASSET_EXT.test(filename) && !hasNullByte(bytes)) {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const res = rigsStore.createFile(rigId, path, text);
      if (res.ok) return { ok: true, path, binary: false };
      // Overwrite existing file cleanly if user re-uploads the same filename
      if (rigsStore.editFile(rigId, path, text)) {
        rigsStore.selectFile(rigId, path);
        return { ok: true, path, binary: false };
      }
      return res;
    } catch {
      // Fall through to binary base64 if not valid UTF-8.
    }
  }

  const res = rigsStore.uploadBinaryAsset(rigId, path, {
    mimeType: file.type || "application/octet-stream",
    sizeBytes: bytes.byteLength,
    base64: encodeBase64Bytes(bytes),
  });
  return { ...res, binary: true };
}
