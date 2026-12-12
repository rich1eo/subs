/**
 * The contract between the workflows and a subtitle site. It is modelled on OpenSubtitles.com,
 * the only provider: its data model (subtitles with numeric file ids, movies and shows called
 * "features"), hash matching, server-side conversion and a daily download quota.
 *
 * Workflows depend on this file only, never on a provider's own client or response types.
 */

export type Log = (message: string) => void;

/* ------------------------------------------------------------------ results */

/** One downloadable file of a subtitle; a subtitle with several is a multi-part (CD1/CD2) set. */
export interface SubtitleFile {
  file_id: number;
  cd_number: number | null;
  file_name: string | null;
}

/** The movie or episode a subtitle was uploaded for. */
export interface FeatureDetails {
  feature_id: number | null;
  feature_type: string | null;
  title: string | null;
  /** The show's title, for an episode. */
  parent_title: string | null;
  year: number | null;
  imdb_id: number | null;
  tmdb_id: number | null;
  season_number: number | null;
  episode_number: number | null;
}

export interface Subtitle {
  id: string;
  language: string | null;
  release: string | null;
  download_count: number;
  ratings: number | null;
  votes: number | null;
  hearing_impaired: boolean;
  hd: boolean;
  fps: number | null;
  from_trusted: boolean;
  foreign_parts_only: boolean;
  ai_translated: boolean;
  machine_translated: boolean;
  /** The site matched this subtitle to the video file by its hash. */
  moviehash_match: boolean;
  upload_date: string | null;
  url: string | null;
  uploader: string | null;
  feature: FeatureDetails | null;
  files: SubtitleFile[];
}

export type FeatureType = "movie" | "tvshow" | "episode";

/** A movie, show or episode as the site lists it. */
export interface Feature {
  feature_id: number;
  type: FeatureType | null;
  title: string | null;
  original_title: string | null;
  year: number | null;
  imdb_id: number | null;
  tmdb_id: number | null;
  subtitles_count: number | null;
}

/* ------------------------------------------------------------------- search */

export type Tristate = "include" | "exclude" | "only";

/**
 * What to search for, already worked out by the search workflow: the title, season and
 * episode come from the user or from the video's file name.
 */
export interface SubtitleQuery {
  /** Path of the video file; the provider may hash it to find exact matches. */
  file?: string;
  title?: string;
  year?: number;
  season?: number;
  episode?: number;
  type?: "movie" | "episode";
  imdbId?: number;
  tmdbId?: number;
  /** Most preferred first. */
  languages: string[];
  hearingImpaired?: Tristate;
  includeAi?: boolean;
  includeMachine?: boolean;
  trustedOnly?: boolean;
  /** Resolve the title to the exact movie or show first (default true). */
  exactTitle?: boolean;
  /** Result pages to read (1–5, default 1). */
  pages?: number;
}

export interface ProviderSearch {
  /** Unranked, without duplicates. */
  subtitles: Subtitle[];
  /** Matches the site reported, which may be more than it returned. */
  totalCount: number;
  /** The filters sent to the site, shown with --json. */
  filters: Record<string, string | number | boolean | null | undefined>;
  /** The video file's hash, when it was hashed. */
  moviehash: string | null;
  /** The movie or show the title was resolved to, if any. */
  resolvedFeature: Feature | null;
  notes: string[];
}

/* ----------------------------------------------------------------- download */

/** One file to download, with the conversion the site should apply. */
export interface ObtainRequest {
  fileId: number;
  format?: string;
  inFps?: number;
  outFps?: number;
  timeshift?: number;
}

/** Identifies a request (file and conversion): the name it is cached under. */
export function requestKey(req: ObtainRequest): string {
  const parts = [String(req.fileId)];
  if (req.format) parts.push(`f-${req.format}`);
  if (req.inFps !== undefined && req.outFps !== undefined) parts.push(`fps-${req.inFps}-${req.outFps}`);
  if (req.timeshift !== undefined) parts.push(`shift-${req.timeshift}`);
  return parts.join("_").replace(/[^A-Za-z0-9._-]/g, "");
}

export interface Quota {
  remaining: number | null;
  requests: number | null;
  reset_time: string | null;
  reset_time_utc: string | null;
}

export interface Downloaded {
  bytes: Uint8Array;
  fileName: string | null;
  /** Set when this download used one of the day's downloads. */
  quota: Quota | null;
  /**
   * Call once the file is stored safely. Until then the provider keeps what it needs to get
   * the file again without spending another download (OpenSubtitles: the download link).
   */
  settle(): Promise<void>;
}

/** A small JSON store that survives between runs, for a provider's own state. */
export interface ProviderStore {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

/* ----------------------------------------------------------------- provider */

export interface SubtitleProvider {
  /** Short, stable id, e.g. "opensubtitles". */
  readonly id: string;
  /** Name to show people, e.g. "OpenSubtitles.com". */
  readonly name: string;
  /** Search; uses no downloads. */
  search(query: SubtitleQuery): Promise<ProviderSearch>;
  /** Get one file. May use one of the day's downloads; errors with kind "quota" when none are left. */
  download(req: ObtainRequest, log: Log): Promise<Downloaded>;
  /** Downloads left today for this account, or null when the site can't say (e.g. not logged in). */
  remainingDownloads(): Promise<number | null>;
}
