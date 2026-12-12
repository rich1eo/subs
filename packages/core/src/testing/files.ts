/** Temporary folders and fake video files for tests. */

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function tempDir(prefix = "subs-test-"): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/** A fake video: deterministic bytes, big enough (≥128 KiB) to hash. */
export async function makeVideo(dir: string, name: string, seed = 1, size = 200_000): Promise<string> {
  const bytes = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    bytes[i] = x >>> 24;
  }
  const path = join(dir, name);
  await writeFile(path, bytes);
  return path;
}
