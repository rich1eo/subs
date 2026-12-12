/** Filename parsing with guessit-js (OpenSubtitles' TypeScript port of Python guessit, LGPL-3.0). */

import { guessit } from "guessit-js";

export interface Guess {
  title: string | null;
  year: number | null;
  season: number | null;
  episode: number | null;
  type: "movie" | "episode" | null;
  release_group: string | null;
  /** The filename without directory and extension, used to rank subtitle releases. */
  release_name: string;
}

const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);
const s = (v: unknown): string | null => {
  const x = first(v);
  return typeof x === "string" && x.length > 0 ? x : null;
};
const n = (v: unknown): number | null => {
  const x = first(v);
  return typeof x === "number" && Number.isFinite(x) ? x : null;
};

const KNOWN_EXTENSION =
  /\.(mkv|mp4|avi|m4v|mov|wmv|mpg|mpeg|ts|m2ts|webm|flv|vob|divx|3gp|ogv|rmvb|srt|sub|ass|ssa|vtt|idx)$/i;

export function releaseName(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename;
  return base.replace(KNOWN_EXTENSION, "");
}

export function guessFilename(filename: string): Guess {
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const raw = guessit(base) as Record<string, unknown>;
  return {
    title: s(raw.title),
    year: n(raw.year),
    season: n(raw.season),
    episode: n(raw.episode),
    type: raw.type === "episode" ? "episode" : raw.type === "movie" ? "movie" : null,
    release_group: s(raw.release_group),
    release_name: releaseName(base),
  };
}

/** True when a free-text query looks like a release name ("Show.S01E02.1080p") rather than a title. */
export function looksLikeReleaseName(query: string): boolean {
  return /\bS\d{1,2}E\d{1,3}\b/i.test(query) || (!/\s/.test(query) && /[._]/.test(query));
}
