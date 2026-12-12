/** Subtitle records from GET /subtitles. */

import type { Subtitle, SubtitleFile } from "../../provider";
import { arr, bool, idStr, num, obj, str } from "./fields";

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
