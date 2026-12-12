/**
 * The download cache on disk: subtitle files already downloaded (keyed by `requestKey`), and
 * small JSON stores a provider keeps between runs (OpenSubtitles: links not fetched yet).
 */

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { ProviderStore } from "../providers/provider";

export interface CachedMeta {
  file_id: number;
  file_name: string | null;
  fetched_at: string;
}

async function writeAtomic(path: string, data: string | Uint8Array, mode = 0o600): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, data, { mode });
  await rename(tmp, path);
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return null;
  }
}

export class SubtitleCache {
  constructor(readonly dir: string) {}

  private filePath(key: string) {
    return join(this.dir, "files", `${key}.bin`);
  }
  private metaPath(key: string) {
    return join(this.dir, "files", `${key}.json`);
  }

  async getFile(key: string): Promise<{ bytes: Uint8Array; meta: CachedMeta } | null> {
    const meta = await readJson<CachedMeta>(this.metaPath(key));
    if (!meta) return null;
    try {
      return { bytes: new Uint8Array(await readFile(this.filePath(key))), meta };
    } catch {
      return null;
    }
  }

  async hasFile(key: string): Promise<boolean> {
    return (await this.getFile(key)) !== null;
  }

  async putFile(key: string, bytes: Uint8Array, meta: CachedMeta): Promise<void> {
    await writeAtomic(this.filePath(key), bytes);
    await writeAtomic(this.metaPath(key), JSON.stringify(meta));
  }

  /** A JSON store in its own folder of the cache, e.g. `store("grants")`. */
  store(folder: string): ProviderStore {
    const path = (key: string) => join(this.dir, folder, `${key}.json`);
    return {
      get: <T>(key: string) => readJson<T>(path(key)),
      put: (key, value) => writeAtomic(path(key), JSON.stringify(value)),
      delete: (key) => rm(path(key), { force: true }),
    };
  }
}
