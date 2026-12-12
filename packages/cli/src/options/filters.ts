/** Search filters (--lang, --season, ...) → a core SearchSpec. Used by search and get. */

import { type Config, parseLanguageList, type SearchSpec, type Tristate } from "@subs/core";

import { usageError } from "../errors";
import { idOpt, intOpt } from "./values";

export const FILTER_OPTIONS = {
  lang: { type: "string", short: "l" },
  season: { type: "string", short: "s" },
  episode: { type: "string", short: "e" },
  year: { type: "string" },
  imdb: { type: "string" },
  tmdb: { type: "string" },
  type: { type: "string" },
  hi: { type: "string" },
  "include-ai": { type: "boolean" },
  "include-mt": { type: "boolean" },
  trusted: { type: "boolean" },
  fuzzy: { type: "boolean" },
  pages: { type: "string" },
} as const;

export const FILTER_HELP = `Filters:
  -l, --lang <codes>     Languages, most preferred first (e.g. en or en,de). Default: config "languages"
  -s, --season <n>       Season number (read from the filename when omitted)
  -e, --episode <n>      Episode number (read from the filename when omitted)
      --year <yyyy>      Release year
      --imdb <id>        IMDb id (tt0133093); with --season/--episode, the show's id
      --tmdb <id>        TMDB id; with --season/--episode, the show's id
      --type <t>         movie | episode
      --hi <mode>        Hearing-impaired subtitles: include (default) | exclude | only
      --include-ai       Include AI-translated subtitles (excluded by default)
      --include-mt       Include machine-translated subtitles (excluded by default)
      --trusted          Only subtitles from trusted uploaders
      --fuzzy            Plain text search instead of resolving the exact title first
      --pages <n>        Result pages of 50 to read (1-5, default 1)`;

function tristateOpt(value: string | undefined, name: string): Tristate | undefined {
  if (value === undefined) return undefined;
  if (value === "include" || value === "exclude" || value === "only") return value;
  throw usageError(`--${name} must be include, exclude or only.`);
}

function typeOpt(value: string | undefined): "movie" | "episode" | undefined {
  if (value === undefined) return undefined;
  if (value === "movie" || value === "episode") return value;
  throw usageError("--type must be movie or episode.");
}

export function languagesFrom(value: string | undefined, config: Config): string[] {
  return value !== undefined ? parseLanguageList(value) : config.languages;
}

interface FilterValues {
  lang?: string;
  season?: string;
  episode?: string;
  year?: string;
  imdb?: string;
  tmdb?: string;
  type?: string;
  hi?: string;
  "include-ai"?: boolean;
  "include-mt"?: boolean;
  trusted?: boolean;
  fuzzy?: boolean;
  pages?: string;
}

export function specFrom(values: FilterValues, config: Config): Omit<SearchSpec, "query" | "file"> {
  return {
    languages: languagesFrom(values.lang, config),
    season: intOpt(values.season, "season", 0, 999),
    episode: intOpt(values.episode, "episode", 0, 9999),
    year: intOpt(values.year, "year", 1870, 2100),
    imdbId: idOpt(values.imdb, "imdb"),
    tmdbId: idOpt(values.tmdb, "tmdb"),
    type: typeOpt(values.type),
    hearingImpaired: tristateOpt(values.hi, "hi"),
    includeAi: values["include-ai"] ?? config.includeAi,
    includeMachine: values["include-mt"] ?? false,
    trustedOnly: values.trusted ?? false,
    exactTitle: !values.fuzzy,
    pages: intOpt(values.pages, "pages", 1, 5),
  };
}
