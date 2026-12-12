/** A flat, display-ready view of one ranked subtitle: what `--json` prints and what any UI lists. */
import type { Ranked } from "../providers/opensubtitles/rank";

export interface ResultView {
  rank: number;
  file_id: number;
  subtitle_id: string;
  language: string | null;
  release: string | null;
  file_name: string | null;
  files: number;
  downloads: number;
  rating: number | null;
  votes: number | null;
  hash_match: boolean;
  hearing_impaired: boolean;
  trusted: boolean;
  ai_translated: boolean;
  machine_translated: boolean;
  fps: number | null;
  uploaded: string | null;
  uploader: string | null;
  title: string | null;
  year: number | null;
  season: number | null;
  episode: number | null;
  url: string | null;
  score: number;
}

export function toView(r: Ranked, index: number): ResultView {
  const s = r.subtitle;
  const f = s.feature;
  const file = s.files[0];
  return {
    rank: index + 1,
    file_id: file?.file_id ?? 0,
    subtitle_id: s.id,
    language: s.language,
    release: s.release,
    file_name: file?.file_name ?? null,
    files: s.files.length,
    downloads: s.download_count,
    rating: s.ratings,
    votes: s.votes,
    hash_match: s.moviehash_match,
    hearing_impaired: s.hearing_impaired,
    trusted: s.from_trusted,
    ai_translated: s.ai_translated,
    machine_translated: s.machine_translated,
    fps: s.fps,
    uploaded: s.upload_date ? s.upload_date.slice(0, 10) : null,
    uploader: s.uploader,
    title: f?.parent_title ?? f?.title ?? null,
    year: f?.year ?? null,
    season: f?.season_number ?? null,
    episode: f?.episode_number ?? null,
    url: s.url,
    score: Math.round(r.score * 10) / 10,
  };
}

export function flags(v: ResultView): string {
  const out: string[] = [];
  if (v.hash_match) out.push("hash");
  if (v.trusted) out.push("trusted");
  if (v.hearing_impaired) out.push("HI");
  if (v.ai_translated) out.push("AI");
  if (v.machine_translated) out.push("MT");
  if (v.files > 1) out.push(`${v.files}cd`);
  return out.join(" ");
}

export function describeTarget(v: ResultView): string {
  const parts = [v.title ?? "?"];
  if (v.season !== null && v.episode !== null)
    parts.push(`S${String(v.season).padStart(2, "0")}E${String(v.episode).padStart(2, "0")}`);
  else if (v.year) parts.push(`(${v.year})`);
  return parts.join(" ");
}
