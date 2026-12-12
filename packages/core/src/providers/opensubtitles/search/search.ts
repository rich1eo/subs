/**
 * Searching OpenSubtitles: hashes the video file, resolves the title to the exact movie or
 * show, then runs the searches (which use no download quota). Ranking is done by the caller.
 */

import { describeError, invalidInput } from "../../../errors";
import { hashFile } from "../../../media/hash";
import type { Feature, FeatureType, ProviderSearch, Subtitle, SubtitleQuery } from "../../provider";
import type { OpenSubtitlesClient } from "../api/client";
import type { Params } from "../api/query";
import { pickExactFeature } from "./features";
import { collectPages, dedupe } from "./pages";

export async function searchOpenSubtitles(client: OpenSubtitlesClient, spec: SubtitleQuery): Promise<ProviderSearch> {
  const notes: string[] = [];
  const { title, season, episode, year, type } = spec;
  const episodic = season !== undefined || episode !== undefined || type === "episode";

  let moviehash: string | null = null;
  if (spec.file) {
    try {
      moviehash = (await hashFile(spec.file)).moviehash;
    } catch (err) {
      notes.push(`No file hash (${describeError(err)}); matching by name only.`);
    }
  }

  // A file that couldn't be hashed and gave no title leaves nothing to search by.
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

  return { subtitles: dedupe(collected), totalCount, filters, moviehash, resolvedFeature, notes };
}
