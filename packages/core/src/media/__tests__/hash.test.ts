import { describe, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { tempDir } from "../../testing";
import { HASH_CHUNK, hashFile, hashFromChunks, MIN_HASH_SIZE } from "../hash";

const zeros = () => new Uint8Array(HASH_CHUNK);

describe("hashFromChunks", () => {
  test("an all-zero file hashes to its size", () => {
    expect(hashFromChunks(131072, zeros(), zeros())).toBe("0000000000020000");
    expect(hashFromChunks(4_295_033_890, zeros(), zeros())).toBe((4_295_033_890).toString(16).padStart(16, "0"));
  });

  test("adds head and tail as little-endian uint64 words", () => {
    const head = zeros();
    const tail = zeros();
    head[0] = 0x01; // word 0 of head = 1
    head[8] = 0x02; // word 1 of head = 2
    tail[HASH_CHUNK - 8] = 0x03; // last word of tail = 3
    tail[HASH_CHUNK - 1] = 0x10; // ... plus 0x10 << 56
    const expected = 131072n + 1n + 2n + 3n + (0x10n << 56n);
    expect(hashFromChunks(131072, head, tail)).toBe(expected.toString(16).padStart(16, "0"));
  });

  test("wraps around at 2^64", () => {
    const head = zeros();
    head.fill(0xff, 0, 8); // 2^64 - 1
    // size + (2^64 - 1) = size - 1 (mod 2^64)
    expect(hashFromChunks(131072, head, zeros())).toBe((131072 - 1).toString(16).padStart(16, "0"));
  });
});

describe("hashFile", () => {
  test("reads the first and last 64 KiB of a file", async () => {
    const dir = await tempDir();
    const size = 300_000;
    const bytes = new Uint8Array(size);
    bytes[0] = 7; // head word 0
    bytes[size - HASH_CHUNK] = 9; // tail word 0
    bytes[150_000] = 0xff; // middle: must not count
    const path = join(dir, "video.mkv");
    await writeFile(path, bytes);
    const result = await hashFile(path);
    expect(result.size).toBe(size);
    expect(result.moviehash).toBe((BigInt(size) + 7n + 9n).toString(16).padStart(16, "0"));
  });

  test("rejects files under 128 KiB", async () => {
    const dir = await tempDir();
    const path = join(dir, "tiny.mkv");
    await writeFile(path, new Uint8Array(MIN_HASH_SIZE - 1));
    await expect(hashFile(path)).rejects.toThrow(/too small/);
  });
});
