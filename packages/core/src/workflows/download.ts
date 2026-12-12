import type { ProcessOptions } from "../media/encoding";
/**
 * Getting the bytes of a subtitle while spending as little quota as possible.
 *
 * Quota is spent by POST /download, not by fetching the link it returns. So:
 *  1. a file already downloaded (same file_id and conversion) comes from the cache;
 *  2. a link obtained earlier but not fetched yet (e.g. the network failed) is reused;
 *  3. only otherwise is a new download requested, and its link is saved before
 *     the file is fetched.
 */
import { ApiError, type DownloadRequest, type OpenSubtitlesClient } from "../providers/opensubtitles/client";
import type { PendingGrant, SubtitleCache } from "../storage/cache";

export interface ObtainRequest {
  fileId: number;
  format?: string;
  inFps?: number;
  outFps?: number;
  timeshift?: number;
}

/** How a subtitle is requested (format, frame rate, shift) and written (encoding, tags). */
export interface OutputSettings extends ProcessOptions {
  format: string;
  inFps?: number;
  outFps?: number;
  timeshift?: number;
}

export function obtainRequestFor(fileId: number, output: OutputSettings): ObtainRequest {
  return { fileId, format: output.format, inFps: output.inFps, outFps: output.outFps, timeshift: output.timeshift };
}

/** What the download steps need from the core. */
export interface Services {
  client: OpenSubtitlesClient;
  cache: SubtitleCache;
}

export type Log = (message: string) => void;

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

/** Responses meaning "this link is no longer valid", as opposed to a temporary failure. */
const EXPIRED_LINK_STATUSES = new Set([403, 404, 410]);

export function cacheKey(req: ObtainRequest): string {
  const parts = [String(req.fileId)];
  if (req.format) parts.push(`f-${req.format}`);
  if (req.inFps !== undefined && req.outFps !== undefined) parts.push(`fps-${req.inFps}-${req.outFps}`);
  if (req.timeshift !== undefined) parts.push(`shift-${req.timeshift}`);
  return parts.join("_").replace(/[^A-Za-z0-9._-]/g, "");
}

export async function obtainSubtitle(
  client: OpenSubtitlesClient,
  cache: SubtitleCache,
  req: ObtainRequest,
  log: Log = () => {},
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
