/** Terminal rendering of result views. */

import { flags, type ResultView } from "@subs/core";

export const FLAGS_LEGEND =
  "flags: hash = exact match for your file · trusted = trusted uploader · HI = hearing impaired · AI/MT = AI/machine translated · 2cd = multi-part";

const RELEASE_MIN_WIDTH = 20;
const FLAGS_MAX_WIDTH = 16;
const UPLOADER_MAX_WIDTH = 16;

interface Column {
  title: string;
  width: number;
  right: boolean;
  cell: (v: ResultView) => string;
}

function pad(s: string, width: number, right = false): string {
  if (s.length > width) return `${s.slice(0, Math.max(0, width - 1))}…`;
  return right ? s.padStart(width) : s.padEnd(width);
}

/**
 * One row per result, each followed by the subtitle's page on its own line. Columns are as wide as
 * their content; RELEASE takes the rest of the line, and UPLOADER gives way first when the terminal
 * is narrow. The URL is never padded or cut, so the terminal can open it: the page names the
 * translator, which the API doesn't.
 */
export function renderTable(views: ResultView[], columns: number): string {
  const sized = (title: string, cell: Column["cell"], o: { right?: boolean; max?: number } = {}): Column => ({
    title,
    cell,
    right: o.right ?? false,
    width: Math.min(o.max ?? Infinity, Math.max(title.length, ...views.map((v) => cell(v).length))),
  });
  const rank = sized("#", (v) => String(v.rank), { right: true });
  const uploader = sized("UPLOADER", (v) => v.uploader ?? "?", { max: UPLOADER_MAX_WIDTH });
  const release = sized("RELEASE", (v) => v.release ?? v.file_name ?? "");
  const all = [
    rank,
    sized("LANG", (v) => v.language ?? "?"),
    sized("DOWNLOADS", (v) => v.downloads.toLocaleString("en-US"), { right: true }),
    sized("FLAGS", flags, { max: FLAGS_MAX_WIDTH }),
    uploader,
    release,
    sized("FILE_ID", (v) => String(v.file_id), { right: true }),
  ];
  // RELEASE and UPLOADER share what the other columns and the single-space gaps leave. The release
  // name tells candidates apart (its end is the release group), so it is served first.
  const others = all.filter((c) => c !== uploader && c !== release);
  const space = columns - others.reduce((sum, c) => sum + c.width, 0) - (all.length - 1);
  const uploaderMin = uploader.title.length;
  release.width = Math.max(RELEASE_MIN_WIDTH, Math.min(release.width, space - uploaderMin));
  uploader.width = Math.max(uploaderMin, Math.min(uploader.width, space - release.width));
  const linkIndent = " ".repeat(rank.width + 1);

  const lines = [all.map((c) => pad(c.title, c.width, c.right)).join(" ")];
  for (const v of views) {
    lines.push(all.map((c) => pad(c.cell(v), c.width, c.right)).join(" "));
    if (v.url) lines.push(`${linkIndent}${v.url}`);
  }
  return lines.join("\n");
}
