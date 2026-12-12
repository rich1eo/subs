/** A SubtitleProvider without OpenSubtitles, to test the workflows on the contract alone. */

import { SubsError } from "../errors";
import { parseSubtitle } from "../providers/opensubtitles/parse/subtitles";
import type { ObtainRequest, Subtitle, SubtitleProvider } from "../providers/provider";
import { SRT, type SubOpts, subRecord } from "./fixtures";

/**
 * An in-memory SubtitleProvider: no network and no OpenSubtitles client, so workflow tests
 * show the workflows need nothing but the provider contract. Search returns the subtitles
 * for the query's languages (and episode, when given). `remaining` limits downloads; with
 * `reportsRemaining: false` the limit only shows when a download fails, as if not logged in.
 */
export function fakeProvider(records: SubOpts[], o: { remaining?: number; reportsRemaining?: boolean } = {}) {
  const subtitles: Subtitle[] = records.map((r) => parseSubtitle(subRecord(r))!);
  const downloads: ObtainRequest[] = [];
  const settled: number[] = [];
  let remaining = o.remaining ?? null;
  const provider: SubtitleProvider = {
    id: "fake",
    name: "Fake",
    search: async (query) => {
      const found = subtitles.filter(
        (s) =>
          query.languages.includes(s.language ?? "") &&
          (query.episode === undefined || s.feature?.episode_number === query.episode),
      );
      return {
        subtitles: found,
        totalCount: found.length,
        filters: {},
        moviehash: null,
        resolvedFeature: null,
        notes: [],
      };
    },
    download: async (req) => {
      if (remaining !== null && remaining <= 0) throw new SubsError("No downloads left today.", "quota");
      if (remaining !== null) remaining--;
      downloads.push(req);
      return {
        bytes: new TextEncoder().encode(SRT),
        fileName: `fake-${req.fileId}.srt`,
        quota: remaining === null ? null : { remaining, requests: null, reset_time: null, reset_time_utc: null },
        settle: async () => {
          settled.push(req.fileId);
        },
      };
    },
    remainingDownloads: async () => (o.reportsRemaining === false ? null : remaining),
  };
  return { provider, downloads, settled };
}
