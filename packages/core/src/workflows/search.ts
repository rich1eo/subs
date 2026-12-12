/**
 * Search: works out what to look for from a video file or a query, asks the provider, and
 * ranks what it returns. Uses no downloads.
 */

import { basename } from "node:path";

import { invalidInput } from "../errors";
import { type Guess, guessFilename, looksLikeReleaseName, releaseName } from "../media/guess";
import type { Feature, SubtitleProvider, SubtitleQuery } from "../providers/provider";
import { rank, type Ranked } from "../providers/rank";

export interface SearchSpec extends Omit<SubtitleQuery, "title"> {
  /** Free-text title or release name. */
  query?: string;
  /** Path of a local video file: hashed and parsed for title, season and episode. */
  file?: string;
}

export interface SearchOutcome {
  /** The filters sent to the site (without the hash). */
  filters: Record<string, string | number | boolean | null | undefined>;
  guessed: Guess | null;
  moviehash: string | null;
  resolvedFeature: Feature | null;
  totalCount: number;
  /** Best first. */
  results: Ranked[];
  notes: string[];
}

export async function searchSubtitles(provider: SubtitleProvider, spec: SearchSpec): Promise<SearchOutcome> {
  if (spec.languages.length === 0)
    throw invalidInput(
      "No subtitle language given: pass --lang (e.g. --lang en) or set a default with `subs config set languages en`.",
    );
  let guessed: Guess | null = null;
  let title: string | undefined;
  if (spec.file) {
    guessed = guessFilename(spec.file);
    title = spec.query ?? guessed.title ?? releaseName(basename(spec.file));
  } else if (spec.query) {
    if (looksLikeReleaseName(spec.query)) guessed = guessFilename(spec.query);
    title = guessed?.title ?? spec.query;
  }
  if (!title && !spec.imdbId && !spec.tmdbId && !spec.file) {
    throw invalidInput("Nothing to search for: give a title, a video file, --imdb or --tmdb.");
  }

  const { query: _query, ...rest } = spec;
  const query: SubtitleQuery = {
    ...rest,
    title,
    season: spec.season ?? guessed?.season ?? undefined,
    episode: spec.episode ?? guessed?.episode ?? undefined,
    year: spec.year ?? guessed?.year ?? undefined,
    type: spec.type ?? guessed?.type ?? undefined,
  };
  const found = await provider.search(query);
  const results = rank(found.subtitles, {
    title,
    year: query.year,
    season: query.season,
    episode: query.episode,
    release: guessed?.release_name ?? (spec.file ? releaseName(basename(spec.file)) : undefined),
    releaseGroup: guessed?.release_group ?? undefined,
    languages: spec.languages,
  });
  return {
    filters: found.filters,
    guessed,
    moviehash: found.moviehash,
    resolvedFeature: found.resolvedFeature,
    totalCount: found.totalCount,
    results,
    notes: found.notes,
  };
}
