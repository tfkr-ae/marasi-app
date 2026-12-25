// Content-Type classifier and conditional magic-byte / markup sniffer for
// HTTP response rendering. Pure JS so it loads under node --test.
import { parseMediaType, resolveBodyFormat } from "../httpHighlight/resolveBody.js";

const GENERIC_TYPES = new Set(["", "application/octet-stream", "binary/octet-stream"]);
const VIDEO_BRANDS = new Set(["mp41", "mp42", "isom", "iso2", "iso5", "iso6", "avc1", "M4V ", "qt  ", "dash", "msdh"]);

const hasBytesAt = (buf, offset, seq) => seq.every((byte, i) => buf[offset + i] === byte);
const asciiAt = (buf, offset, str) => hasBytesAt(buf, offset, Array.from(str, (c) => c.charCodeAt(0)));

function sniffFtyp(buf) {
  if (buf.length < 12 || !asciiAt(buf, 4, "ftyp")) return null;
  const brands = [];
  const major = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
  brands.push(major);
  const limit = Math.min(buf.length, 64);
  for (let i = 16; i + 4 <= limit; i += 4) {
    brands.push(String.fromCharCode(buf[i], buf[i + 1], buf[i + 2], buf[i + 3]));
  }
  if (brands.some((b) => b === "avif" || b === "avis")) {
    return { kind: "image", mime: "image/avif" };
  }
  if (major === "M4A " || major === "M4B ") {
    return { kind: "audio", mime: "audio/mp4" };
  }
  if (brands.some((b) => VIDEO_BRANDS.has(b))) {
    return { kind: "video", mime: "video/mp4" };
  }
  return null;
}

function sniffOgg(buf) {
  if (!asciiAt(buf, 0, "OggS")) return null;
  const sample = new TextDecoder("latin1").decode(buf.subarray(0, Math.min(buf.length, 128)));
  if (sample.includes("theora") || sample.includes("VP80") || sample.includes("fishead")) {
    return { kind: "video", mime: "video/ogg" };
  }
  return { kind: "audio", mime: "audio/ogg" };
}

function sniffMagicBytes(buf) {
  if (hasBytesAt(buf, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { kind: "image", mime: "image/png" };
  }
  if (hasBytesAt(buf, 0, [0xff, 0xd8, 0xff])) {
    return { kind: "image", mime: "image/jpeg" };
  }
  if (asciiAt(buf, 0, "GIF87a") || asciiAt(buf, 0, "GIF89a")) {
    return { kind: "image", mime: "image/gif" };
  }
  // RIFF container: WebP or WAV
  if (asciiAt(buf, 0, "RIFF") && buf.length >= 12) {
    if (asciiAt(buf, 8, "WEBP")) return { kind: "image", mime: "image/webp" };
    if (asciiAt(buf, 8, "WAVE")) return { kind: "audio", mime: "audio/wav" };
  }
  // BMP (BM header + 4 reserved zero bytes at offset 6..9)
  if (buf.length >= 14 && asciiAt(buf, 0, "BM") && buf[6] === 0 && buf[7] === 0 && buf[8] === 0 && buf[9] === 0) {
    return { kind: "image", mime: "image/bmp" };
  }
  if (hasBytesAt(buf, 0, [0x00, 0x00, 0x01, 0x00]) && buf.length >= 6) {
    return { kind: "image", mime: "image/x-icon" };
  }
  // ISO BMFF (AVIF, MP4, MOV, M4A)
  const ftyp = sniffFtyp(buf);
  if (ftyp) return ftyp;
  // WebM / Matroska EBML
  if (hasBytesAt(buf, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
    return { kind: "video", mime: "video/webm" };
  }
  const ogg = sniffOgg(buf);
  if (ogg) return ogg;
  if (asciiAt(buf, 0, "fLaC")) {
    return { kind: "audio", mime: "audio/flac" };
  }
  // MP3 (ID3 tag or MPEG frame sync)
  if (
    asciiAt(buf, 0, "ID3") ||
    (buf.length >= 4 &&
      buf[0] === 0xff &&
      (buf[1] & 0xe0) === 0xe0 &&
      (buf[1] & 0x18) !== 0x08 &&
      (buf[1] & 0x06) !== 0x00 &&
      (buf[2] & 0xf0) !== 0xf0)
  ) {
    return { kind: "audio", mime: "audio/mpeg" };
  }
  return null;
}

function hasControlBytes(buf) {
  const limit = Math.min(buf.length, 256);
  for (let i = 0; i < limit; i++) {
    const b = buf[i];
    if ((b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) || b === 0x7f) return true;
  }
  return false;
}

function sniffMarkupBytes(buf) {
  if (hasControlBytes(buf)) return null;
  const sample = new TextDecoder("utf-8", { fatal: false }).decode(buf.subarray(0, Math.min(buf.length, 1024)));
  const trimmed = sample.trimStart();
  if (!trimmed.startsWith("<")) return null;

  // Strip leading comments when checking for <svg or <?xml ... <svg
  let stripped = trimmed;
  while (stripped.startsWith("<!--")) {
    const end = stripped.indexOf("-->", 4);
    if (end < 0) return null;
    stripped = stripped.slice(end + 3).trimStart();
  }
  if (/^<svg(?=[\s/>])/i.test(stripped)) {
    return { kind: "svg", mime: "image/svg+xml" };
  }
  if (/^<\?xml\b/i.test(stripped)) {
    const afterXml = stripped.replace(/^<\?xml[\s\S]*?\?>/i, "").trimStart();
    if (/^(?:<!doctype\s+svg[^>]*>\s*)?<svg(?=[\s/>])/i.test(afterXml)) {
      return { kind: "svg", mime: "image/svg+xml" };
    }
  }
  if (resolveBodyFormat({ contentType: "", bodyPreview: trimmed }) === "html") {
    return { kind: "html", mime: "text/html" };
  }
  return null;
}

/**
 * Classifies a decoded HTTP response for rendering.
 * Specific Content-Type headers are trusted verbatim (nosniff semantics).
 * Sniffing runs only when Content-Type is missing or generic octet-stream.
 */
export function classifyResponse({ contentType = "", bodyBytes = null } = {}) {
  const mime = parseMediaType(contentType);

  if (!GENERIC_TYPES.has(mime)) {
    if (mime === "text/html" || mime === "application/xhtml+xml") {
      return { kind: "html", mime };
    }
    if (mime === "image/svg+xml") {
      return { kind: "svg", mime };
    }
    if (mime.startsWith("image/")) {
      return { kind: "image", mime };
    }
    if (mime.startsWith("video/")) {
      return { kind: "video", mime };
    }
    if (mime.startsWith("audio/")) {
      return { kind: "audio", mime };
    }
    return { kind: "unsupported", mime };
  }

  if (bodyBytes && bodyBytes.length > 0) {
    const binary = sniffMagicBytes(bodyBytes);
    if (binary) return binary;
    const markup = sniffMarkupBytes(bodyBytes);
    if (markup) return markup;
  }

  return { kind: "unsupported", mime };
}
