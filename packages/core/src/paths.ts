import { readdir } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

export const VIDEO_EXTENSIONS = new Set([
  "mkv",
  "mp4",
  "avi",
  "m4v",
  "mov",
  "wmv",
  "mpg",
  "mpeg",
  "ts",
  "m2ts",
  "webm",
  "flv",
  "vob",
  "divx",
  "3gp",
  "ogv",
  "rmvb",
]);
export const SUBTITLE_EXTENSIONS = new Set(["srt", "sub", "ass", "ssa", "vtt", "idx", "smi", "mpl", "dfxp", "txt"]);
/** API `sub_format` → file extension. */
export const FORMAT_EXTENSIONS: Record<string, string> = {
  srt: "srt",
  webvtt: "vtt",
  sub: "sub",
  mpl: "mpl",
  dfxp: "dfxp",
  txt: "txt",
};
export const SUB_FORMATS = Object.keys(FORMAT_EXTENSIONS);

const extOf = (name: string) => extname(name).slice(1).toLowerCase();

export function isVideoFile(path: string): boolean {
  return VIDEO_EXTENSIONS.has(extOf(path));
}

export function stripExtension(name: string): string {
  const ext = extname(name);
  return ext ? name.slice(0, -ext.length) : name;
}

export function extensionForFormat(format: string): string {
  return FORMAT_EXTENSIONS[format] ?? "srt";
}

/**
 * Where a subtitle for `video` goes: same folder, same base name, so TV
 * players pick it up ("Movie.2024.mkv" → "Movie.2024.srt", or
 * "Movie.2024.en.srt" with a language suffix).
 */
export function subtitlePathFor(video: string, opts: { language?: string | null; format?: string } = {}): string {
  const lang = opts.language ? `.${opts.language.replace(/[^A-Za-z0-9-]/g, "")}` : "";
  return join(dirname(video), `${stripExtension(basename(video))}${lang}.${extensionForFormat(opts.format ?? "srt")}`);
}

/** A safe local file name from an untrusted name (e.g. the API's file_name). */
export function sanitizeFileName(name: string | null | undefined, fallback: string, ext: string): string {
  let base = (name ?? "").split(/[\\/]/).pop() ?? "";
  base = base
    // oxlint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/^[.\s]+/, "")
    .trim()
    .slice(0, 150);
  if (!base) base = fallback;
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

/** Video files directly inside `dir` (not recursive), sorted; hidden and "._" files are skipped. */
export async function findVideos(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && !e.name.startsWith(".") && isVideoFile(e.name))
    .map((e) => join(dir, e.name))
    .toSorted((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Subtitle files next to `video` that a player would pair with it ("Movie.srt", "Movie.en.srt", ...). */
export async function existingSubtitles(video: string): Promise<string[]> {
  const dir = dirname(video);
  const stem = stripExtension(basename(video));
  const entries = await readdir(dir);
  return entries
    .filter(
      (name) => SUBTITLE_EXTENSIONS.has(extOf(name)) && (stripExtension(name) === stem || name.startsWith(`${stem}.`)),
    )
    .map((name) => join(dir, name));
}
