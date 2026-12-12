/** Resolving a title to the exact movie or show OpenSubtitles lists it under. */

import type { Feature, FeatureType } from "../../provider";
import { normTitle } from "../../rank";

/**
 * The feature whose title matches exactly; prefers the year, then the one with the most subtitles.
 *
 * Moved here from providers/rank.ts, which is adapted from the official OpenSubtitles MCP server
 * (github.com/opensubtitles/mcp.opensubtitles.com, src/results.ts), MIT License, Copyright (c) 2024 OpenSubtitles.
 */
export function pickExactFeature(
  features: Feature[],
  title: string,
  year?: number,
  type?: FeatureType,
): Feature | null {
  const want = normTitle(title);
  if (!want) return null;
  const exact = features.filter(
    (f) => (!type || f.type === type) && [f.title, f.original_title].some((t) => normTitle(t) === want),
  );
  if (exact.length === 0) return null;
  const pool = year ? exact.filter((f) => f.year === year) : exact;
  if (pool.length === 0) return null;
  return pool.toSorted((a, b) => (b.subtitles_count ?? 0) - (a.subtitles_count ?? 0))[0] ?? null;
}
