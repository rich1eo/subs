/**
 * OpenSubtitles hash ("moviehash"): the file size plus the first and last
 * 64 KiB read as little-endian uint64 words, summed modulo 2^64, written as
 * 16 hex digits. See https://github.com/opensubtitles/oshash.
 */

import { stat } from "node:fs/promises";

export const HASH_CHUNK = 65536;
/** The API only hashes files of at least 128 KiB. */
export const MIN_HASH_SIZE = HASH_CHUNK * 2;
const MASK = (1n << 64n) - 1n;

export function hashFromChunks(size: number | bigint, head: Uint8Array, tail: Uint8Array): string {
  let hash = BigInt(size) & MASK;
  for (const buf of [head, tail]) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    for (let i = 0; i + 8 <= buf.byteLength; i += 8) hash = (hash + view.getBigUint64(i, true)) & MASK;
  }
  return hash.toString(16).padStart(16, "0");
}

export async function hashFile(path: string): Promise<{ moviehash: string; size: number }> {
  const info = await stat(path);
  if (!info.isFile()) throw new Error(`${path} is not a regular file`);
  if (info.size < MIN_HASH_SIZE) throw new Error(`file is smaller than ${MIN_HASH_SIZE} bytes, too small to hash`);
  const file = Bun.file(path);
  const head = new Uint8Array(await file.slice(0, HASH_CHUNK).arrayBuffer());
  const tail = new Uint8Array(await file.slice(info.size - HASH_CHUNK, info.size).arrayBuffer());
  return { moviehash: hashFromChunks(info.size, head, tail), size: info.size };
}
