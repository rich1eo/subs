/**
 * Getting the bytes of a subtitle while spending as little quota as possible.
 *
 * Quota is spent by POST /download, not by fetching the link it returns. So:
 *  1. a file already downloaded (same file_id and conversion) comes from the cache;
 *  2. a link obtained earlier but not fetched yet (e.g. the network failed) is reused;
 *  3. only otherwise is a new download requested, and its link is saved before
 *     the file is fetched.
 */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { ApiError, type DownloadRequest, type OpenSubtitlesClient } from "./api/client";

export interface ObtainRequest {
  fileId: number;
  format?: string;
  inFps?: number;
  outFps?: number;
  timeshift?: number;
}

export interface Quota {
  remaining: number | null;
  requests: number | null;
  reset_time: string | null;
  reset_time_utc: string | null;
}

export interface Obtained {
  bytes: Uint8Array;
  fileName: string | null;
  fromCache: boolean;
  /** Present when this call used a download from the quota. */
  quota: Quota | null;
}

interface CachedMeta {
  file_id: number;
  file_name: string | null;
  fetched_at: string;
}

interface PendingGrant {
  link: string;
  file_name: string | null;
  created_at: number;
}

/** Download links stay valid for a few hours; reuse them for at most this long. */
const GRANT_TTL_MS = 2 * 3600_000;
/** Responses meaning "this link is no longer valid", as opposed to a temporary failure. */
const EXPIRED_LINK_STATUSES = new Set([403, 404, 410]);

export function cacheKey(req: ObtainRequest): string {
  const parts = [String(req.fileId)];
  if (req.format) parts.push(`f-${req.format}`);
  if (req.inFps !== undefined && req.outFps !== undefined) parts.push(`fps-${req.inFps}-${req.outFps}`);
  if (req.timeshift !== undefined) parts.push(`shift-${req.timeshift}`);
  return parts.join("_").replace(/[^A-Za-z0-9._-]/g, "");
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

export async function obtainSubtitle(
  client: OpenSubtitlesClient,
  cache: SubtitleCache,
  req: ObtainRequest,
  log: (message: string) => void = () => {},
): Promise<Obtained> {
  const key = cacheKey(req);
  const hit = await cache.getFile(key);
  if (hit) return { bytes: hit.bytes, fileName: hit.meta.file_name, fromCache: true, quota: null };

  const pending = await cache.getGrant(key);
  if (pending) {
    log("Reusing a download link obtained earlier (no quota used).");
    try {
      return await finish(cache, key, req.fileId, pending, null, client);
    } catch (err) {
      // Only a link the host no longer honours is worth a new download; for
      // anything else (5xx, timeouts, empty body) keep the link and let the user retry.
      if (!(err instanceof ApiError) || !EXPIRED_LINK_STATUSES.has(err.status)) throw err;
      log("That link has expired; requesting a new one.");
      await cache.deleteGrant(key);
    }
  }

  const body: DownloadRequest = { file_id: req.fileId };
  if (req.format) body.sub_format = req.format;
  if (req.inFps !== undefined && req.outFps !== undefined) {
    body.in_fps = req.inFps;
    body.out_fps = req.outFps;
  }
  if (req.timeshift !== undefined) body.timeshift = req.timeshift;
  const grant = await client.requestDownload(body);
  const quota: Quota = {
    remaining: grant.remaining,
    requests: grant.requests,
    reset_time: grant.reset_time,
    reset_time_utc: grant.reset_time_utc,
  };
  const saved: PendingGrant = { link: grant.link, file_name: grant.file_name, created_at: Date.now() };
  await cache.putGrant(key, saved);
  return finish(cache, key, req.fileId, saved, quota, client);
}

async function finish(
  cache: SubtitleCache,
  key: string,
  fileId: number,
  grant: PendingGrant,
  quota: Quota | null,
  client: OpenSubtitlesClient,
): Promise<Obtained> {
  const bytes = await client.fetchFile(grant.link);
  await cache.putFile(key, bytes, {
    file_id: fileId,
    file_name: grant.file_name,
    fetched_at: new Date().toISOString(),
  });
  await cache.deleteGrant(key);
  return { bytes, fileName: grant.file_name, fromCache: false, quota };
}
