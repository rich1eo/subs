/** Test data: a subtitle file and /subtitles records shaped like the real API's. */

export const SRT =
  "1\n00:00:01,000 --> 00:00:02,500\n<i>Hello</i> world\n\n2\n00:00:03,000 --> 00:00:04,000\n{\\an8}Привет\n";

export interface SubOpts {
  id: string;
  fileId: number;
  release: string;
  language?: string;
  downloads?: number;
  hashMatch?: boolean;
  files?: number;
  title?: string;
  parentTitle?: string;
  season?: number;
  episode?: number;
  year?: number;
  trusted?: boolean;
}

/** A /subtitles record shaped like the real API's. */
export function subRecord(o: SubOpts) {
  const files = Array.from({ length: o.files ?? 1 }, (_, i) => ({
    file_id: o.fileId + i,
    cd_number: i + 1,
    file_name: `${o.release}${o.files ? `.cd${i + 1}` : ""}`,
  }));
  return {
    id: o.id,
    type: "subtitle",
    attributes: {
      subtitle_id: o.id,
      language: o.language ?? "en",
      download_count: o.downloads ?? 100,
      hearing_impaired: false,
      hd: true,
      fps: 23.976,
      votes: 0,
      ratings: 0,
      from_trusted: o.trusted ?? false,
      foreign_parts_only: false,
      upload_date: "2025-01-02T03:04:05Z",
      ai_translated: false,
      machine_translated: false,
      ...(o.hashMatch ? { moviehash_match: true } : {}),
      release: o.release,
      uploader: { uploader_id: 1, name: "someone", rank: "user" },
      feature_details: {
        feature_id: 999,
        feature_type: o.season !== undefined ? "Episode" : "Movie",
        year: o.year ?? 2024,
        title: o.title ?? "Some Show",
        parent_title: o.parentTitle ?? null,
        season_number: o.season ?? null,
        episode_number: o.episode ?? null,
      },
      url: `https://www.opensubtitles.com/en/subtitles/${o.id}`,
      files,
    },
  };
}
