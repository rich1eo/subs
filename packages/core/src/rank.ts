/**
 * Ranking of subtitle search results, best first.
 *
 * Adapted from the official OpenSubtitles MCP server
 * (github.com/opensubtitles/mcp.opensubtitles.com, src/results.ts),
 * MIT License, Copyright (c) 2024 OpenSubtitles.
 */
import type { Feature, FeatureType, Subtitle } from "./api/types";

export function normTitle(t: string | null | undefined): string {
  return (t ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^(the|a|an) /, "")
    .trim();
}

function tokens(s: string | null | undefined): Set<string> {
  return new Set(
    (s ?? "")
      .toLowerCase()
      .replace(/\.[a-z0-9]{2,4}$/, "")
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 0),
  );
}

/** Jaccard similarity of release-name tokens (0..1). */
export function releaseSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  const A = tokens(a);
  const B = tokens(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export interface RankContext {
  title?: string;
  year?: number;
  season?: number;
  episode?: number;
  /** Release name of the video, e.g. "Show.S01E02.1080p.WEB.h264-GRP". */
  release?: string;
  releaseGroup?: string;
  /** Preferred languages, most preferred first. */
  languages?: string[];
}

export interface Ranked {
  subtitle: Subtitle;
  score: number;
}

export function score(r: Subtitle, ctx: RankContext): number {
  let s = 0;
  if (r.moviehash_match) s += 1000;
  const f = r.feature;
  if (ctx.title && f) {
    const want = normTitle(ctx.title);
    const have = [f.title, f.parent_title].map(normTitle).filter(Boolean);
    if (have.includes(want)) s += 100;
    else if (have.some((h) => h.startsWith(want) || want.startsWith(h))) s += 20;
  }
  if (ctx.year && f?.year === ctx.year) s += 30;
  if (ctx.season !== undefined && f?.season_number === ctx.season) s += 40;
  if (ctx.episode !== undefined && f?.episode_number === ctx.episode) s += 40;
  if (ctx.release) {
    const bestFile = Math.max(0, ...r.files.map((file) => releaseSimilarity(ctx.release, file.file_name)));
    s += 200 * Math.max(releaseSimilarity(ctx.release, r.release), bestFile);
  }
  if (ctx.releaseGroup && r.release?.toLowerCase().includes(ctx.releaseGroup.toLowerCase())) s += 40;
  if (ctx.languages?.length && r.language) {
    const idx = ctx.languages.findIndex((l) => l.toLowerCase() === r.language!.toLowerCase());
    if (idx >= 0) s += Math.max(0, 10 - idx * 2);
  }
  if (r.from_trusted) s += 5;
  if (r.ai_translated) s -= 5;
  if (r.machine_translated) s -= 15;
  // A multi-part (CD1/CD2) set can't be paired with a single video file.
  if (r.files.length > 1) s -= 300;
  s += 3 * Math.log10(1 + r.download_count);
  return s;
}

/** Stable sort by score, highest first. */
export function rank(results: Subtitle[], ctx: RankContext): Ranked[] {
  return results
    .map((subtitle, i) => ({ subtitle, i, score: score(subtitle, ctx) }))
    .toSorted((a, b) => b.score - a.score || a.i - b.i)
    .map((r) => ({ subtitle: r.subtitle, score: r.score }));
}

/** The feature whose title matches exactly; prefers the year, then the one with the most subtitles. */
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
