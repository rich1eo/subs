/**
 * Making a downloaded subtitle TV-friendly: optional re-encoding and removal of
 * formatting tags. With the defaults (encoding "keep", tags kept) the bytes are
 * written exactly as OpenSubtitles sent them.
 */

import chardet from "chardet";
import iconv from "iconv-lite";

/** "keep", "utf8", "utf8-bom", or any encoding iconv-lite knows (e.g. "windows-1251"). */
export type OutputEncoding = string;

export function isValidEncoding(name: string): boolean {
  return name === "keep" || name === "utf8" || name === "utf8-bom" || iconv.encodingExists(name);
}

const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf]);

function startsWith(bytes: Uint8Array, prefix: ArrayLike<number>): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) if (bytes[i] !== prefix[i]) return false;
  return true;
}

export interface Decoded {
  text: string;
  /** Detected source encoding, e.g. "utf-8", "utf-8-bom", "windows-1251". */
  encoding: string;
}

export function decodeSubtitle(bytes: Uint8Array): Decoded {
  if (startsWith(bytes, UTF8_BOM))
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "utf-8-bom" };
  if (startsWith(bytes, [0xff, 0xfe]))
    return { text: iconv.decode(Buffer.from(bytes.subarray(2)), "utf-16le"), encoding: "utf-16le" };
  if (startsWith(bytes, [0xfe, 0xff]))
    return { text: iconv.decode(Buffer.from(bytes.subarray(2)), "utf-16be"), encoding: "utf-16be" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    // Not UTF-8: guess the legacy code page.
  }
  const detected = chardet.detect(bytes);
  const encoding = detected && iconv.encodingExists(detected) ? detected.toLowerCase() : "windows-1252";
  return { text: iconv.decode(Buffer.from(bytes), encoding), encoding };
}

/** Remove ASS override blocks ({\an8}) and HTML-style tags (<i>, <b>, <u>, <s>, <font>). */
export function stripTags(text: string): string {
  return text.replace(/\{\\[^}]*\}/g, "").replace(/<\/?(?:i|b|u|s|font)\b[^>]*>/gi, "");
}

export function encodeSubtitle(text: string, encoding: string): Uint8Array {
  const e = encoding.toLowerCase();
  if (e === "utf8" || e === "utf-8") return new TextEncoder().encode(text);
  if (e === "utf8-bom" || e === "utf-8-bom") {
    const body = new TextEncoder().encode(text);
    const out = new Uint8Array(UTF8_BOM.length + body.length);
    out.set(UTF8_BOM, 0);
    out.set(body, UTF8_BOM.length);
    return out;
  }
  return new Uint8Array(iconv.encode(text, encoding));
}

export interface ProcessOptions {
  encoding: OutputEncoding;
  stripTags: boolean;
}

export interface Processed {
  bytes: Uint8Array;
  changed: boolean;
  sourceEncoding: string | null;
  outputEncoding: string;
  /** Some characters could not be represented in the output encoding and became "?". */
  lossy: boolean;
}

export function processSubtitle(bytes: Uint8Array, opts: ProcessOptions): Processed {
  if (opts.encoding === "keep" && !opts.stripTags) {
    return { bytes, changed: false, sourceEncoding: null, outputEncoding: "unchanged", lossy: false };
  }
  const decoded = decodeSubtitle(bytes);
  const text = opts.stripTags ? stripTags(decoded.text) : decoded.text;
  const target = opts.encoding === "keep" ? decoded.encoding : opts.encoding;
  const out = encodeSubtitle(text, target);
  const lossy =
    !["utf8", "utf-8", "utf8-bom", "utf-8-bom", "utf-16le", "utf-16be"].includes(target.toLowerCase()) &&
    iconv.decode(Buffer.from(out), target) !== text;
  return { bytes: out, changed: true, sourceEncoding: decoded.encoding, outputEncoding: target, lossy };
}
