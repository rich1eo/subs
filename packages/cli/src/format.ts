/** Terminal rendering of result views. */

import { flags, type ResultView } from "@subs/core";

export const FLAGS_LEGEND =
  "flags: hash = exact match for your file · trusted = trusted uploader · HI = hearing impaired · AI/MT = AI/machine translated · 2cd = multi-part";

function pad(s: string, width: number, right = false): string {
  if (s.length > width) return `${s.slice(0, Math.max(0, width - 1))}…`;
  return right ? s.padStart(width) : s.padEnd(width);
}

export function renderTable(views: ResultView[], columns: number): string {
  const fixed = { rank: 3, lang: 5, downloads: 9, flags: 16, fileId: 10 };
  const releaseWidth = Math.max(
    20,
    columns - (fixed.rank + fixed.lang + fixed.downloads + fixed.flags + fixed.fileId + 6),
  );
  const header = [
    pad("#", fixed.rank, true),
    pad("LANG", fixed.lang),
    pad("DOWNLOADS", fixed.downloads, true),
    pad("FLAGS", fixed.flags),
    pad("RELEASE", releaseWidth),
    pad("FILE_ID", fixed.fileId, true),
  ].join(" ");
  const rows = views.map((v) =>
    [
      pad(String(v.rank), fixed.rank, true),
      pad(v.language ?? "?", fixed.lang),
      pad(v.downloads.toLocaleString("en-US"), fixed.downloads, true),
      pad(flags(v), fixed.flags),
      pad(v.release ?? v.file_name ?? "", releaseWidth),
      pad(String(v.file_id), fixed.fileId, true),
    ].join(" "),
  );
  return [header, ...rows].join("\n");
}
