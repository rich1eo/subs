/**
 * The download cache on disk: subtitle files already downloaded, and download links obtained
 * but not fetched yet. Both are keyed by `cacheKey` (workflows/download.ts).
 */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface CachedMeta {
  file_id: number;
  file_name: string | null;
  fetched_at: string;
}

export interface PendingGrant {
  link: string;
  file_name: string | null;
  created_at: number;
}

/** Download links stay valid for a few hours; reuse them for at most this long. */
const GRANT_TTL_MS = 2 * 3600_000;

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
  private grantPath(key: string) {
    return join(this.dir, "grants", `${key}.json`);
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

  async getGrant(key: string): Promise<PendingGrant | null> {
    const grant = await readJson<PendingGrant>(this.grantPath(key));
    if (!grant) return null;
    if (typeof grant.link !== "string" || Date.now() - grant.created_at > GRANT_TTL_MS) {
      await this.deleteGrant(key);
      return null;
    }
    return grant;
  }

  async putGrant(key: string, grant: PendingGrant): Promise<void> {
    await writeAtomic(this.grantPath(key), JSON.stringify(grant));
  }

  async deleteGrant(key: string): Promise<void> {
    await rm(this.grantPath(key), { force: true });
  }
}
