/**
 * Getting the bytes of a subtitle while spending as little quota as possible: a file already
 * downloaded (same file and conversion) comes from the cache; otherwise the provider gets it,
 * and the file is cached before the provider is told it is stored safely.
 */

import type { ProcessOptions } from "../media/encoding";
import { type Log, type ObtainRequest, type Quota, requestKey, type SubtitleProvider } from "../providers/provider";
import type { SubtitleCache } from "../storage/cache";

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
  provider: SubtitleProvider;
  cache: SubtitleCache;
}

export interface Obtained {
  bytes: Uint8Array;
  fileName: string | null;
  fromCache: boolean;
  /** Present when this call used a download from the quota. */
  quota: Quota | null;
}

export async function obtainSubtitle(services: Services, req: ObtainRequest, log: Log = () => {}): Promise<Obtained> {
  const key = requestKey(req);
  const hit = await services.cache.getFile(key);
  if (hit) return { bytes: hit.bytes, fileName: hit.meta.file_name, fromCache: true, quota: null };

  const got = await services.provider.download(req, log);
  await services.cache.putFile(key, got.bytes, {
    file_id: req.fileId,
    file_name: got.fileName,
    fetched_at: new Date().toISOString(),
  });
  await got.settle();
  return { bytes: got.bytes, fileName: got.fileName, fromCache: false, quota: got.quota };
}
