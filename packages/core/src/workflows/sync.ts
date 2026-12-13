/**
 * Fixing a subtitle's timing: line it up with a subtitle track inside the video (MKV), or with
 * another subtitle file of the same video, then rewrite its times. Works offline; no API calls.
 *
 * The subtitle is only rewritten when the fit is clearly right, and the first original is kept as
 * "<subtitle>.orig" (an extension players ignore). A subtitle already in sync is left alone.
 */

import { copyFile, open, readFile, rename, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";

import { invalidInput, SubsError } from "../errors";
import { alignCues, type Alignment } from "../media/align";
import { existingSubtitles } from "../media/files";
import { readSubtitleTracks, type SubtitleTrack } from "../media/mkv";
import { retimeSrt, srtCueStarts } from "../media/srt-timing";
import type { Log } from "../providers/provider";
import { pathExists } from "./save";

export interface SyncRequest {
  video: string;
  /** The subtitle to fix; default: the one .srt next to the video. */
  subtitle?: string;
  /** Line up with this subtitle file instead of a track inside the video. */
  ref?: string;
  /** Which subtitle track of the video to line up with (its track number); default: the fullest text track. */
  track?: number;
  dryRun?: boolean;
}

/** A subtitle track inside the video; field names match the CLI's `--json` output. */
export interface TrackInfo {
  track: number;
  codec: string;
  kind: "text" | "image";
  language: string;
  name: string;
  forced: boolean;
  default: boolean;
  cues: number;
}

/** The result of a sync; field names match the CLI's `--json` output. */
export interface SyncResult {
  /** "synced": rewritten; "dry_run": would be; "in_sync": already right, left alone. */
  status: "synced" | "dry_run" | "in_sync";
  video: string;
  subtitle: string;
  /** Where the original is (or would be) kept; null when nothing changes. */
  backup: string | null;
  reference: { file: string; track: number | null; cues: number };
  /** The video's subtitle tracks (empty with a reference file). */
  tracks: TrackInfo[];
  fit: {
    ratio: number;
    offset_ms: number;
    /** How far the first and the last cue move (ms). */
    shift_first_ms: number;
    shift_last_ms: number;
    /** Cues that start within 0.2 s of a reference cue after the fit. */
    matched: number;
    cues: number;
    median_error_ms: number;
  };
}

/**
 * Shifts smaller than this everywhere in the film leave the subtitle as it is. Two subtitles of
 * the same film, made apart, time the same line up to a few hundred milliseconds differently, so
 * a smaller shift is the method's noise, not a timing problem anyone would see.
 */
const IN_SYNC_MS = 300;
/** Tracks named in a refusal; a video can carry dozens. */
const TRACKS_LISTED = 5;
const MIN_CUES = 10;

const isSrt = (path: string) => extname(path).toLowerCase() === ".srt";
const ms = (n: number) => Math.round(n);

function clock(t: number): string {
  const s = Math.max(0, Math.round(t / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

async function readBytes(path: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path));
  } catch {
    throw invalidInput(`No such file: ${path}`);
  }
}

/** The subtitle to fix: the one given, or the only .srt next to the video. */
async function pickSubtitle(video: string, given: string | undefined): Promise<string> {
  if (given) {
    if (!isSrt(given)) throw invalidInput(`Only .srt subtitles can be synced: ${given}`);
    return resolve(given);
  }
  const srts = (await existingSubtitles(video)).filter(isSrt).toSorted();
  if (srts.length === 0) throw invalidInput(`There is no .srt subtitle next to ${video}. Name the subtitle file.`);
  if (srts.length > 1)
    throw invalidInput(
      `There are several subtitles next to ${video} (${srts.map((s) => basename(s)).join(", ")}). Name the one to sync.`,
    );
  return srts[0]!;
}

const info = (t: SubtitleTrack): TrackInfo => ({
  track: t.number,
  codec: t.codec,
  kind: t.kind,
  language: t.language,
  name: t.name,
  forced: t.forced,
  default: t.default,
  cues: t.starts.length,
});

/**
 * The tracks to try, best first: the one asked for, else every track with enough cues, full (not
 * forced) before forced, text before image, more cues first.
 */
function trackCandidates(video: string, tracks: SubtitleTrack[], wanted: number | undefined): SubtitleTrack[] {
  if (wanted !== undefined) {
    const t = tracks.find((x) => x.number === wanted);
    if (!t)
      throw invalidInput(
        `${video} has no subtitle track ${wanted}${tracks.length ? ` (its subtitle tracks: ${tracks.map((x) => x.number).join(", ")})` : ""}.`,
      );
    return [t];
  }
  const usable = tracks.filter((t) => t.starts.length >= MIN_CUES);
  if (usable.length === 0)
    throw new SubsError(
      `${video} has no subtitle track to line up with. Use another subtitle of this video as the reference.`,
    );
  return usable.toSorted(
    (a, b) =>
      Number(a.forced) - Number(b.forced) ||
      Number(a.kind !== "text") - Number(b.kind !== "text") ||
      b.starts.length - a.starts.length,
  );
}

const describeTrack = (t: SubtitleTrack) =>
  `${t.number} (${[t.language, t.name, t.forced ? "forced" : ""].filter(Boolean).join(", ")}, ${t.starts.length} cues)`;

/** A subtitle with every time set to zero: what is left to compare is its text. */
const textOnly = (bytes: Uint8Array) => retimeSrt(bytes, () => 0).bytes;

/** "same": the backup is this subtitle with other times (its original); "other": a different subtitle. */
async function backupState(backup: string, subtitle: Uint8Array): Promise<"none" | "same" | "other"> {
  if (!(await pathExists(backup))) return "none";
  return Buffer.from(textOnly(await readBytes(backup))).equals(Buffer.from(textOnly(subtitle))) ? "same" : "other";
}

/** True when the file starts with the EBML magic number that MKV and WebM files have. */
async function isMatroska(path: string): Promise<boolean> {
  const fh = await open(path, "r");
  try {
    const head = new Uint8Array(4);
    await fh.read(head, 0, 4, 0);
    return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  } finally {
    await fh.close();
  }
}

function refuse(subtitle: string, reference: string, a: Alignment, cues: number, more = ""): SubsError {
  if (a.verdict === "uneven") {
    const p = a.uneven[0]!;
    return new SubsError(
      `${basename(subtitle)} lines up with ${reference} in some parts of the film but not in others ` +
        `(from ${clock(p.from)} it needs ${(p.extra / 1000).toFixed(1)} s more), so the video is probably a different cut.${more} Nothing was changed.`,
    );
  }
  return new SubsError(
    `Couldn't line up ${basename(subtitle)} with ${reference}: only ${a.fit.matched} of ${cues} cues match, ` +
      `about ${Math.round(a.fit.chance)} would by chance. Is it the same film?${more} Nothing was changed.`,
  );
}

/** Line a subtitle up with a reference and rewrite its times (or, with dryRun, only report the fit). */
export async function syncSubtitle(req: SyncRequest, log: Log = () => {}): Promise<SyncResult> {
  const video = resolve(req.video);
  if (!(await pathExists(video))) throw invalidInput(`No such file: ${req.video}`);
  const subtitle = await pickSubtitle(video, req.subtitle);
  const subBytes = await readBytes(subtitle);
  const subStarts = srtCueStarts(subBytes);
  if (subStarts.length < MIN_CUES) throw new SubsError(`${subtitle} has too few cues to sync (${subStarts.length}).`);

  let tracks: TrackInfo[] = [];
  let all: SubtitleTrack[] = [];
  const candidates: { reference: SyncResult["reference"]; starts: number[]; label: string }[] = [];
  if (req.ref) {
    const refPath = resolve(req.ref);
    if (!isSrt(refPath)) throw invalidInput(`The reference must be an .srt file: ${req.ref}`);
    if (refPath === subtitle) throw invalidInput("The reference is the subtitle itself.");
    const starts = srtCueStarts(await readBytes(refPath));
    candidates.push({
      reference: { file: refPath, track: null, cues: starts.length },
      starts,
      label: basename(refPath),
    });
  } else {
    if (!(await isMatroska(video)))
      throw invalidInput(
        `${basename(video)} is not an MKV file, and subtitle tracks can only be read from MKV. Use another subtitle of this video as the reference.`,
      );
    log(`Reading the subtitle tracks of ${basename(video)}…`);
    all = await readSubtitleTracks(video);
    tracks = all.map(info);
    for (const t of trackCandidates(video, all, req.track))
      candidates.push({
        reference: { file: video, track: t.number, cues: t.starts.length },
        starts: t.starts,
        label: `track ${t.number} (${[t.language, t.name].filter(Boolean).join(", ")})`,
      });
  }
  if (candidates[0]!.starts.length < MIN_CUES)
    throw new SubsError(`The reference has too few cues to sync with (${candidates[0]!.starts.length}).`);

  // The first reference that fits clearly; if none does, the reason the first one gave.
  let chosen: { reference: SyncResult["reference"]; a: Alignment } | null = null;
  let firstMiss: { label: string; a: Alignment } | null = null;
  for (const c of candidates) {
    const a = alignCues(subStarts, c.starts);
    if (a.verdict === "good") {
      chosen = { reference: c.reference, a };
      break;
    }
    firstMiss ??= { label: c.label, a };
  }
  if (!chosen) {
    const more =
      all.length === 0
        ? ""
        : ` Subtitle tracks in the video: ${all.slice(0, TRACKS_LISTED).map(describeTrack).join("; ")}` +
          (all.length > TRACKS_LISTED ? ` and ${all.length - TRACKS_LISTED} more` : "") +
          (candidates.length > 1 ? `; none of the ${candidates.length} usable ones fits.` : ".");
    throw refuse(subtitle, firstMiss!.label, firstMiss!.a, subStarts.length, more);
  }
  const { reference, a } = chosen;
  const { ratio, offset } = a.fit;
  const map = (t: number) => ratio * t + offset;
  const first = Math.min(...subStarts);
  const last = Math.max(...subStarts);
  const fit: SyncResult["fit"] = {
    ratio: Number(ratio.toFixed(6)),
    offset_ms: ms(offset),
    shift_first_ms: ms(map(first) - first),
    shift_last_ms: ms(map(last) - last),
    matched: a.fit.matched,
    cues: subStarts.length,
    median_error_ms: a.fit.medianError,
  };
  const result = (status: SyncResult["status"], backup: string | null): SyncResult => ({
    status,
    video,
    subtitle,
    backup,
    reference,
    tracks,
    fit,
  });
  if (Math.max(Math.abs(fit.shift_first_ms), Math.abs(fit.shift_last_ms)) < IN_SYNC_MS) return result("in_sync", null);

  const backup = `${subtitle}.orig`;
  const existing = await backupState(backup, subBytes);
  if (existing === "other")
    throw new SubsError(
      `${backup} already exists and holds a different subtitle, so it can't keep this one's original. Move or delete it, then sync again. Nothing was changed.`,
      "exists",
    );
  if (req.dryRun) return result("dry_run", backup);

  const retimed = retimeSrt(subBytes, map);
  if (retimed.clamped > 0) log(`${retimed.clamped} cue(s) would start before 0:00 and now start at 0:00.`);
  // Keep the first original: a later sync must not replace it with an already-shifted file.
  if (existing === "none") await copyFile(subtitle, backup);
  const tmp = `${subtitle}.subs-tmp-${process.pid}`;
  await writeFile(tmp, retimed.bytes);
  await rename(tmp, subtitle);
  return result("synced", backup);
}
