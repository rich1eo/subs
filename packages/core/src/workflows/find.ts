/** Finding and placing a subtitle for one video file. */

import { subtitlePathFor } from "../media/naming";
import type { SubtitleProvider } from "../providers/provider";
import { requestKey } from "../providers/provider";
import type { SubtitleCache } from "../storage/cache";
import { obtainRequestFor, type OutputSettings } from "./download";
import { type SearchOutcome, type SearchSpec, searchSubtitles } from "./search";
import { type ResultView, toView } from "./view";

export interface Candidates {
  outcome: SearchOutcome;
  /** Best first. */
  views: ResultView[];
}

/**
 * Search subtitles for a video file. Multi-part (CD1/CD2) subtitles are left out:
 * they can't be paired with one video file. Free: uses no downloads.
 */
export async function findCandidates(
  provider: SubtitleProvider,
  video: string,
  spec: Omit<SearchSpec, "query" | "file">,
): Promise<Candidates> {
  const outcome = await searchSubtitles(provider, { ...spec, file: video });
  const single = outcome.results.filter((r) => r.subtitle.files.length === 1);
  return { outcome, views: single.map(toView) };
}

/** Where a video's subtitle goes: next to it, same name ("Movie.mkv" → "Movie.srt", or "Movie.en.srt"). */
export function subtitleTargetFor(
  video: string,
  choice: ResultView,
  o: { langSuffix: boolean; format: string },
): string {
  return subtitlePathFor(video, { language: o.langSuffix ? choice.language : null, format: o.format });
}

/** True when this subtitle, with these output settings, was downloaded before, so getting it again is free. */
export function isCached(cache: SubtitleCache, choice: ResultView, output: OutputSettings): Promise<boolean> {
  return cache.hasFile(requestKey(obtainRequestFor(choice.file_id, output)));
}
