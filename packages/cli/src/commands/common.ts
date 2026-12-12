/** Option definitions and parsing shared by the commands. */
import {
  type Config,
  describeError,
  isValidEncoding,
  type OutputSettings,
  parseLanguageList,
  type SearchSpec,
  SUB_FORMATS,
  type Tristate,
} from "@subs/core";

import { usageError } from "../errors";
import type { Io } from "../io";

export const COMMON_OPTIONS = {
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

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

export const OUTPUT_OPTIONS = {
  encoding: { type: "string" },
  "strip-tags": { type: "boolean" },
  "keep-tags": { type: "boolean" },
  format: { type: "string" },
  fps: { type: "string" },
  shift: { type: "string" },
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

export const OUTPUT_HELP = `Output:
      --encoding <enc>   keep (default) | utf8 | utf8-bom | windows-1251 | any iconv encoding
      --strip-tags       Remove <i>, <font>, {\\an8} formatting tags   (--keep-tags overrides config)
      --format <fmt>     Format requested from OpenSubtitles: ${SUB_FORMATS.join(" | ")} (default srt)
      --fps <in:out>     Convert frame rate, e.g. 23.976:25
      --shift <seconds>  Shift all cues, e.g. 1.5 or -2`;

/** Run a parseArgs call, turning its errors into usage errors. */
export function parseOrUsage<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw usageError(describeError(err));
  }
}

export function intOpt(
  value: string | undefined,
  name: string,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw usageError(`--${name} must be a whole number between ${min} and ${max}.`);
  return n;
}

export function numOpt(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw usageError(`--${name} must be a number.`);
  return n;
}

export function idOpt(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const m = /^(?:tt)?0*(\d{1,10})$/i.exec(value.trim());
  if (!m?.[1] || Number(m[1]) === 0) throw usageError(`--${name} must be an id such as tt0133093 or 133093.`);
  return Number(m[1]);
}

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

interface OutputValues {
  encoding?: string;
  "strip-tags"?: boolean;
  "keep-tags"?: boolean;
  format?: string;
  fps?: string;
  shift?: string;
}

export function outputFrom(values: OutputValues, config: Config): OutputSettings {
  const encoding = values.encoding ?? config.encoding;
  if (!isValidEncoding(encoding))
    throw usageError(`Unknown encoding "${encoding}". Use keep, utf8, utf8-bom or e.g. windows-1251.`);
  const format = values.format ?? config.format;
  if (!SUB_FORMATS.includes(format)) throw usageError(`--format must be one of: ${SUB_FORMATS.join(", ")}.`);
  const settings: OutputSettings = {
    encoding,
    stripTags: values["keep-tags"] ? false : (values["strip-tags"] ?? config.stripTags),
    format,
  };
  if (values.fps !== undefined) {
    const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(values.fps);
    if (!m) throw usageError("--fps must look like 23.976:25 (subtitle fps : video fps).");
    settings.inFps = Number(m[1]);
    settings.outFps = Number(m[2]);
  }
  const shift = numOpt(values.shift, "shift");
  if (shift !== undefined) {
    if (Math.abs(shift) > 3600) throw usageError("--shift must be within ±3600 seconds.");
    settings.timeshift = shift;
  }
  return settings;
}

export function printJson(io: Io, data: unknown): void {
  io.out(JSON.stringify(data, null, 2));
}
