/** Saving a subtitle to disk without spending a download twice or overwriting a file by accident. */
import { rename, stat, writeFile } from "node:fs/promises";

import type { OpenSubtitlesClient } from "./api/client";
import { SubsError } from "./errors";
import { type ObtainRequest, obtainSubtitle, type Quota, type SubtitleCache } from "./obtain";
import { type Processed, type ProcessOptions, processSubtitle } from "./subtitle-file";

/** How a subtitle is requested (format, frame rate, shift) and written (encoding, tags). */
export interface OutputSettings extends ProcessOptions {
  format: string;
  inFps?: number;
  outFps?: number;
  timeshift?: number;
}

/** What the download steps need from the core. */
export interface Services {
  client: OpenSubtitlesClient;
  cache: SubtitleCache;
}

export type Log = (message: string) => void;

export function obtainRequestFor(fileId: number, output: OutputSettings): ObtainRequest {
  return { fileId, format: output.format, inFps: output.inFps, outFps: output.outFps, timeshift: output.timeshift };
}

export const pathExists = async (path: string): Promise<boolean> => (await stat(path).catch(() => null)) !== null;

const existsError = (target: string) => new SubsError(`${target} already exists.`, "exists");

/** Re-encode or strip tags as asked, then write atomically. Refuses to overwrite unless `force`. */
export async function writeSubtitleFile(
  target: string,
  bytes: Uint8Array,
  o: { output: ProcessOptions; force: boolean },
  log: Log = () => {},
): Promise<Processed> {
  const processed = processSubtitle(bytes, o.output);
  if (processed.lossy)
    log(`Warning: some characters could not be written in ${processed.outputEncoding} and became "?".`);
  if (!o.force && (await pathExists(target))) throw existsError(target);
  const tmp = `${target}.subs-tmp-${process.pid}`;
  await writeFile(tmp, processed.bytes);
  await rename(tmp, target);
  return processed;
}

/** The result of saving one subtitle; field names match the CLI's `--json` output. */
export interface Saved {
  saved_to: string;
  from_cache: boolean;
  encoding: { source: string | null; output: string; lossy: boolean };
  quota: Quota | null;
}

/**
 * Get one subtitle (from the cache, or by spending a download) and save it at `target`.
 * The target is checked before a download is spent, and again just before writing.
 */
export async function saveSubtitle(
  services: Services,
  fileId: number,
  target: string,
  o: { output: OutputSettings; force: boolean },
  log: Log = () => {},
): Promise<Saved> {
  if (!o.force && (await pathExists(target))) throw existsError(target);
  const obtained = await obtainSubtitle(services.client, services.cache, obtainRequestFor(fileId, o.output), log);
  const processed = await writeSubtitleFile(target, obtained.bytes, o, log);
  return {
    saved_to: target,
    from_cache: obtained.fromCache,
    encoding: { source: processed.sourceEncoding, output: processed.outputEncoding, lossy: processed.lossy },
    quota: obtained.quota,
  };
}
