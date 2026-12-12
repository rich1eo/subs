/** Reading folders: the videos in one, and the subtitles already next to a video. */

import { readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { isSubtitleFile, isVideoFile, stripExtension } from "./naming";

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
    .filter((name) => isSubtitleFile(name) && (stripExtension(name) === stem || name.startsWith(`${stem}.`)))
    .map((name) => join(dir, name));
}
