/** The answer to POST /download: a temporary link and the quota left. */

import { num, obj, str } from "./fields";

export interface DownloadGrant {
  link: string;
  file_name: string | null;
  requests: number | null;
  remaining: number | null;
  reset_time: string | null;
  reset_time_utc: string | null;
  message: string | null;
}

export function parseDownloadGrant(raw: unknown): DownloadGrant {
  const r = obj(raw);
  const link = str(r.link);
  if (!link) throw new Error("Unexpected response from the OpenSubtitles API: no download link.");
  return {
    link,
    file_name: str(r.file_name),
    requests: num(r.requests),
    remaining: num(r.remaining),
    reset_time: str(r.reset_time),
    reset_time_utc: str(r.reset_time_utc),
    message: str(r.message),
  };
}
