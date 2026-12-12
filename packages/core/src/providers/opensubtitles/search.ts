/**
 * Subtitle search: turns a video file or a query into API filters, runs the
 * searches (which use no download quota) and ranks the results.
 */
import { basename } from "node:path";

import { describeError, invalidInput } from "../../errors";
import { type Guess, guessFilename, looksLikeReleaseName, releaseName } from "../../media/guess";
import { hashFile } from "../../media/hash";
import type { OpenSubtitlesClient, Params } from "./client";
import { pickExactFeature, rank, type Ranked } from "./rank";
import type { Feature, FeatureType, Subtitle } from "./types";

export type Tristate = "include" | "exclude" | "only";

export interface SearchSpec {
  /** Free-text title or release name. */
  query?: string;
  /** Path of a local video file: hashed and parsed for title, season and episode. */
  file?: string;
  imdbId?: number;
  tmdbId?: number;
  season?: number;
  episode?: number;
  year?: number;
  type?: "movie" | "episode";
  languages: string[];
  hearingImpaired?: Tristate;
  includeAi?: boolean;
  includeMachine?: boolean;
  trustedOnly?: boolean;
  /** Resolve a title to the exact movie or show first (default true). */
  exactTitle?: boolean;
  /** API pages of 50 results to read (1–5, default 1). */
  pages?: number;
}

export interface SearchOutcome {
  /** The filters sent to /subtitles (without the hash). */
  filters: Params;
  guessed: Guess | null;
  moviehash: string | null;
  resolvedFeature: Feature | null;
  totalCount: number;
  results: Ranked[];
  notes: string[];
}

export async function searchSubtitles(client: OpenSubtitlesClient, spec: SearchSpec): Promise<SearchOutcome> {
  if (spec.languages.length === 0)
    throw invalidInput(
      "No subtitle language given: pass --lang (e.g. --lang en) or set a default with `subs config set languages en`.",
    );
  const notes: string[] = [];
  let guessed: Guess | null = null;
  let moviehash: string | null = null;
  let title: string | undefined;

  if (spec.file) {
    guessed = guessFilename(spec.file);
    title = spec.query ?? guessed.title ?? releaseName(basename(spec.file));
    try {
      moviehash = (await hashFile(spec.file)).moviehash;
    } catch (err) {
      notes.push(`No file hash (${describeError(err)}); matching by name only.`);
    }
  } else if (spec.query) {
    if (looksLikeReleaseName(spec.query)) guessed = guessFilename(spec.query);
    title = guessed?.title ?? spec.query;
  }

  const season = spec.season ?? guessed?.season ?? undefined;
  const episode = spec.episode ?? guessed?.episode ?? undefined;
  const year = spec.year ?? guessed?.year ?? undefined;
  const type = spec.type ?? guessed?.type ?? undefined;
  const episodic = season !== undefined || episode !== undefined || type === "episode";

  if (!title && !spec.imdbId && !spec.tmdbId && !moviehash) {
    throw invalidInput("Nothing to search for: give a title, a video file, --imdb or --tmdb.");
  }

  // Filters shared by every request.
  const base: Params = {
    languages: spec.languages
      .map((l) => l.toLowerCase())
      .toSorted()
      .join(","),
    order_by: "download_count",
    order_direction: "desc",
  };
  if (spec.hearingImpaired && spec.hearingImpaired !== "include") base.hearing_impaired = spec.hearingImpaired;
  if (!spec.includeAi) base.ai_translated = "exclude";
  if (spec.includeMachine) base.machine_translated = "include";
  if (spec.trustedOnly) base.trusted_sources = "only";

  // What to search for: ids beat titles; with season/episode the ids name the show.
  const target: Params = {};
  if (spec.imdbId) target[episodic ? "parent_imdb_id" : "imdb_id"] = spec.imdbId;
  if (spec.tmdbId) target[episodic ? "parent_tmdb_id" : "tmdb_id"] = spec.tmdbId;
  let resolvedFeature: Feature | null = null;
  if (!spec.imdbId && !spec.tmdbId && title) {
    if (spec.exactTitle !== false) {
      const featureType: FeatureType | undefined = episodic ? "tvshow" : type === "movie" ? "movie" : undefined;
      const features = await client.searchFeatures({ query: title, type: featureType });
      resolvedFeature =
        pickExactFeature(features, title, episodic ? undefined : year, featureType) ??
        (episodic || !year ? null : pickExactFeature(features, title, undefined, featureType));
    }
    if (resolvedFeature?.type === "tvshow") target.parent_feature_id = resolvedFeature.feature_id;
    else if (resolvedFeature) target.id = resolvedFeature.feature_id;
    else target.query = title;
  }
  const extra: Params = {};
  if (season !== undefined) extra.season_number = season;
  if (episode !== undefined) extra.episode_number = episode;
  const byId = Boolean(target.id || target.imdb_id || target.tmdb_id);
  if (year && !byId && !episodic) extra.year = year;
  if (type && !target.id && !target.parent_feature_id) extra.type = type;

  const collected: Subtitle[] = [];

  // 1. Exact matches for this very file, whatever title the uploader gave it.
  if (moviehash) {
    const page = await client.searchSubtitles({ ...base, moviehash });
    collected.push(...page.data.filter((s) => s.moviehash_match));
  }

  // 2. Structured search (hash included so the API flags exact matches here too).
  const pages = Math.min(5, Math.max(1, spec.pages ?? 1));
  let filters: Params = { ...base, ...target, ...extra };
  let totalCount = await collectPages(client, { ...filters, moviehash: moviehash ?? undefined }, pages, collected);

  // 3. The resolved title had nothing: fall back to a plain text search.
  if (totalCount === 0 && resolvedFeature && title) {
    notes.push(
      `No subtitles listed under "${resolvedFeature.title}" (${resolvedFeature.feature_id}); searched by text instead.`,
    );
    const { id: _id, parent_feature_id: _pid, ...rest } = filters;
    filters = { ...rest, query: title };
    totalCount = await collectPages(client, { ...filters, moviehash: moviehash ?? undefined }, pages, collected);
  }

  const results = rank(dedupe(collected), {
    title,
    year,
    season,
    episode,
    release: guessed?.release_name ?? (spec.file ? releaseName(basename(spec.file)) : undefined),
    releaseGroup: guessed?.release_group ?? undefined,
    languages: spec.languages,
  });
  return { filters, guessed, moviehash, resolvedFeature, totalCount, results, notes };
}

async function collectPages(
  client: OpenSubtitlesClient,
  params: Params,
  pages: number,
  into: Subtitle[],
): Promise<number> {
  let total = 0;
  for (let p = 1; p <= pages; p++) {
    const page = await client.searchSubtitles(p > 1 ? { ...params, page: p } : params);
    if (p === 1) total = page.total_count;
    into.push(...page.data);
    if (p >= page.total_pages) break;
  }
  return total;
}

/** First occurrence wins, but a hash match seen anywhere is kept. */
function dedupe(items: Subtitle[]): Subtitle[] {
  const byId = new Map<string, Subtitle>();
  for (const s of items) {
    const seen = byId.get(s.id);
    if (!seen) byId.set(s.id, s);
    else if (s.moviehash_match && !seen.moviehash_match) byId.set(s.id, { ...seen, moviehash_match: true });
  }
  return [...byId.values()];
}
