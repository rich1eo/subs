/**
 * Lenient parsing of OpenSubtitles REST API responses.
 *
 * The API leaves many fields null or absent and mixes numbers with numeric
 * strings (a feature's year is "1999" in /features but 1999 in /subtitles).
 * Every field is normalised here, and records are parsed one at a time so a
 * single odd record never hides the others.
 */

type Raw = Record<string, unknown>;

export const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return null;
};
export const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const bool = (v: unknown): boolean => v === true;
const obj = (v: unknown): Raw => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** An id the API may send as a string or a number. */
const idStr = (v: unknown): string | null => str(v) ?? (num(v) === null ? null : String(num(v)));

/* ---------------------------------------------------------------- subtitles */

export interface SubtitleFile {
  file_id: number;
  cd_number: number | null;
  file_name: string | null;
}

export interface FeatureDetails {
  feature_id: number | null;
  feature_type: string | null;
  title: string | null;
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
  moviehash_match: boolean;
  upload_date: string | null;
  url: string | null;
  uploader: string | null;
  feature: FeatureDetails | null;
  files: SubtitleFile[];
}

export interface SearchPage {
  total_count: number;
  total_pages: number;
  page: number;
  data: Subtitle[];
  /** Records dropped because they were malformed or had no files. */
  skipped: number;
}

export function parseSubtitle(raw: unknown): Subtitle | null {
  const r = obj(raw);
  if (r.type !== undefined && r.type !== "subtitle") return null;
  const a = obj(r.attributes);
  const files: SubtitleFile[] = [];
  for (const f of arr(a.files)) {
    const o = obj(f);
    const fileId = num(o.file_id);
    if (fileId !== null) files.push({ file_id: fileId, cd_number: num(o.cd_number), file_name: str(o.file_name) });
  }
  if (files.length === 0) return null;
  const fd = a.feature_details ? obj(a.feature_details) : null;
  return {
    id: idStr(r.id) ?? idStr(a.subtitle_id) ?? "",
    language: str(a.language),
    release: str(a.release),
    download_count: num(a.download_count) ?? 0,
    ratings: num(a.ratings),
    votes: num(a.votes),
    hearing_impaired: bool(a.hearing_impaired),
    hd: bool(a.hd),
    fps: num(a.fps),
    from_trusted: bool(a.from_trusted),
    foreign_parts_only: bool(a.foreign_parts_only),
    ai_translated: bool(a.ai_translated),
    machine_translated: bool(a.machine_translated),
    moviehash_match: bool(a.moviehash_match),
    upload_date: str(a.upload_date),
    url: str(a.url),
    uploader: str(obj(a.uploader).name),
    feature: fd
      ? {
          feature_id: num(fd.feature_id),
          feature_type: str(fd.feature_type),
          title: str(fd.title),
          parent_title: str(fd.parent_title),
          year: num(fd.year),
          imdb_id: num(fd.imdb_id),
          tmdb_id: num(fd.tmdb_id),
          season_number: num(fd.season_number),
          episode_number: num(fd.episode_number),
        }
      : null,
    files,
  };
}

export function parseSearchPage(raw: unknown): SearchPage {
  const r = obj(raw);
  const items = arr(r.data);
  const data: Subtitle[] = [];
  for (const item of items) {
    const s = parseSubtitle(item);
    if (s) data.push(s);
  }
  return {
    total_count: num(r.total_count) ?? data.length,
    total_pages: num(r.total_pages) ?? 1,
    page: num(r.page) ?? 1,
    data,
    skipped: items.length - data.length,
  };
}

/* ----------------------------------------------------------------- features */

export type FeatureType = "movie" | "tvshow" | "episode";

export function normType(t: unknown): FeatureType | null {
  const x = (typeof t === "string" ? t : "").toLowerCase().replace(/[^a-z]/g, "");
  if (x === "movie") return "movie";
  if (x === "tvshow" || x === "tvseries" || x === "show") return "tvshow";
  if (x === "episode") return "episode";
  return null;
}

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

export function parseFeatures(raw: unknown): Feature[] {
  const out: Feature[] = [];
  for (const item of arr(obj(raw).data)) {
    const r = obj(item);
    const a = obj(r.attributes);
    const featureId = num(a.feature_id) ?? num(r.id);
    if (featureId === null) continue;
    out.push({
      feature_id: featureId,
      type: normType(a.feature_type),
      title: str(a.title),
      original_title: str(a.original_title),
      year: num(a.year),
      imdb_id: num(a.imdb_id),
      tmdb_id: num(a.tmdb_id),
      subtitles_count: num(a.subtitles_count),
    });
  }
  return out;
}

/* ------------------------------------------------------- download and users */

export interface DownloadGrant {
  link: string;
  file_name: string | null;
  requests: number | null;
  remaining: number | null;
  reset_time: string | null;
  reset_time_utc: string | null;
  message: string | null;
}

export function parseDownloadGrant(raw: unknown): DownloadGrant {
  const r = obj(raw);
  const link = str(r.link);
  if (!link) throw new Error("Unexpected response from the OpenSubtitles API: no download link.");
  return {
    link,
    file_name: str(r.file_name),
    requests: num(r.requests),
    remaining: num(r.remaining),
    reset_time: str(r.reset_time),
    reset_time_utc: str(r.reset_time_utc),
    message: str(r.message),
  };
}

export interface LoginResult {
  token: string;
  base_url: string | null;
  allowed_downloads: number | null;
  level: string | null;
  vip: boolean;
}

export function parseLogin(raw: unknown): LoginResult {
  const r = obj(raw);
  const token = str(r.token);
  if (!token) throw new Error("Unexpected response from the OpenSubtitles API: login returned no token.");
  const user = obj(r.user);
  return {
    token,
    base_url: str(r.base_url),
    allowed_downloads: num(user.allowed_downloads),
    level: str(user.level),
    vip: bool(user.vip),
  };
}

export interface UserInfo {
  allowed_downloads: number | null;
  downloads_count: number | null;
  remaining_downloads: number | null;
  level: string | null;
  vip: boolean;
}

export function parseUserInfo(raw: unknown): UserInfo {
  const d = obj(obj(raw).data);
  return {
    allowed_downloads: num(d.allowed_downloads),
    downloads_count: num(d.downloads_count),
    remaining_downloads: num(d.remaining_downloads),
    level: str(d.level),
    vip: bool(d.vip),
  };
}

export interface Language {
  code: string;
  name: string;
}

export function parseLanguages(raw: unknown): Language[] {
  const out: Language[] = [];
  for (const item of arr(obj(raw).data)) {
    const o = obj(item);
    const code = str(o.language_code);
    if (code) out.push({ code, name: str(o.language_name) ?? code });
  }
  return out;
}
