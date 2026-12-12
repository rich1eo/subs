/**
 * OpenSubtitles.com as a SubtitleProvider.
 *
 * Quota is spent by POST /download, not by fetching the link it returns. So the link is saved
 * before the file is fetched, and a link obtained earlier but never fetched (e.g. the network
 * failed) is reused instead of spending another download. The caller caches finished files.
 */

import { type Downloaded, type ProviderStore, requestKey, type SubtitleProvider } from "../provider";
import type { DownloadRequest, OpenSubtitlesClient } from "./api/client";
import { ApiError } from "./api/errors";
import { searchOpenSubtitles } from "./search/search";

interface PendingGrant {
  link: string;
  file_name: string | null;
  created_at: number;
}

/** Download links stay valid for a few hours; reuse them for at most this long. */
const GRANT_TTL_MS = 2 * 3600_000;
/** Responses meaning "this link is no longer valid", as opposed to a temporary failure. */
const EXPIRED_LINK_STATUSES = new Set([403, 404, 410]);

export function createOpenSubtitlesProvider(client: OpenSubtitlesClient, grants: ProviderStore): SubtitleProvider {
  async function pendingGrant(key: string): Promise<PendingGrant | null> {
    const grant = await grants.get<PendingGrant>(key);
    if (!grant) return null;
    if (typeof grant.link !== "string" || Date.now() - grant.created_at > GRANT_TTL_MS) {
      await grants.delete(key);
      return null;
    }
    return grant;
  }

  return {
    id: "opensubtitles",
    name: "OpenSubtitles.com",

    search: (query) => searchOpenSubtitles(client, query),

    async download(req, log): Promise<Downloaded> {
      const key = requestKey(req);
      const settle = () => grants.delete(key);

      const pending = await pendingGrant(key);
      if (pending) {
        log("Reusing a download link obtained earlier (no quota used).");
        try {
          const bytes = await client.fetchFile(pending.link);
          return { bytes, fileName: pending.file_name, quota: null, settle };
        } catch (err) {
          // Only a link the host no longer honours is worth a new download; for
          // anything else (5xx, timeouts, empty body) keep the link and let the user retry.
          if (!(err instanceof ApiError) || !EXPIRED_LINK_STATUSES.has(err.status)) throw err;
          log("That link has expired; requesting a new one.");
          await grants.delete(key);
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
      const quota = {
        remaining: grant.remaining,
        requests: grant.requests,
        reset_time: grant.reset_time,
        reset_time_utc: grant.reset_time_utc,
      };
      await grants.put(key, {
        link: grant.link,
        file_name: grant.file_name,
        created_at: Date.now(),
      } satisfies PendingGrant);
      const bytes = await client.fetchFile(grant.link);
      return { bytes, fileName: grant.file_name, quota, settle };
    },

    async remainingDownloads() {
      if (!client.canLogin) return null;
      return (await client.userInfo().catch(() => null))?.remaining_downloads ?? null;
    },
  };
}
