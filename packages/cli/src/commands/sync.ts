/** `subs sync`: fix a subtitle's timing by lining it up with a subtitle track inside the video. */

import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { type SyncResult, syncSubtitle, type TrackInfo } from "@subs/core";

import type { Context } from "../context";
import { EXIT, usageError } from "../errors";
import { printJson } from "../io";
import { COMMON_OPTIONS, intOpt, parseOrUsage } from "../options/values";

export const SYNC_HELP = `Usage: subs sync <video> [subtitle.srt] [options]

Fix a subtitle that runs early, late or drifts (made for another release or
frame rate): its cues are lined up with a subtitle track inside the video, in
any language, and its times are rewritten. Uses no downloads and no network.

The subtitle is the .srt next to the video unless you name one. The first
original is kept as <subtitle>.orig; rename it back to undo. Nothing is
written when the fit is doubtful (not the same film, or a different cut).

Subtitle tracks are read from MKV files. For other videos, or to use another
reference, line up with a subtitle file that is in sync:
      --ref <file.srt>   Line up with this subtitle instead of a track in the video
      --track <n>        Which subtitle track of the video to use (default: the one
                         with the most cues; --dry-run lists them)

  -n, --dry-run          Show the fit and the tracks; change nothing
      --json             Machine-readable output on stdout
  -h, --help             Show this help

Exit codes: 0 ok (synced, or already in sync), 1 no reliable fit or no track
to use, 2 usage (no such file, several subtitles, not MKV without --ref),
7 <subtitle>.orig holds a different subtitle (move it away first)`;

/** A path from the command line, with a leading ~ meaning the home folder. */
const path = (p: string) => resolve(p.replace(/^~(?=[\\/])/, process.env.HOME ?? "~"));

const seconds = (ms: number) => `${ms > 0 ? "+" : ms < 0 ? "−" : ""}${(Math.abs(ms) / 1000).toFixed(2)} s`;

const describeTrack = (t: TrackInfo) =>
  `${t.track}: ${[t.language, t.name, t.codec, t.forced ? "forced" : ""].filter(Boolean).join(", ")} (${t.cues} ${t.cues === 1 ? "cue" : "cues"})`;

/** "24 → 23.976 fps" for the usual frame-rate changes, else the ratio itself. */
function describeRatio(ratio: number): string {
  const known: [number, string][] = [
    [1001 / 1000, "24 → 23.976 fps"],
    [1000 / 1001, "23.976 → 24 fps"],
    [25 / 24, "25 → 24 fps"],
    [24 / 25, "24 → 25 fps"],
    [(25 * 1001) / 24000, "25 → 23.976 fps"],
    [24000 / (25 * 1001), "23.976 → 25 fps"],
  ];
  const hit = known.find(([r]) => Math.abs(r - ratio) < 2e-4);
  return hit ? `${hit[1]} (×${ratio.toFixed(6)})` : `×${ratio.toFixed(6)}`;
}

function report(ctx: Context, r: SyncResult): void {
  const f = r.fit;
  const ref = r.reference.track === null ? r.reference.file : `track ${r.reference.track} of the video`;
  if (r.tracks.length > 0) {
    ctx.io.out("Subtitle tracks in the video:");
    for (const t of r.tracks) ctx.io.out(`  ${describeTrack(t)}${t.track === r.reference.track ? "   ← used" : ""}`);
  }
  ctx.io.out(`Reference: ${ref} (${r.reference.cues} cues)`);
  if (r.status === "in_sync") {
    ctx.io.out(`${r.subtitle} is already in sync (${f.matched} of ${f.cues} cues match). Nothing changed.`);
    return;
  }
  const speed = Math.abs(f.ratio - 1) < 1e-5 ? "" : `, speed ${describeRatio(f.ratio)}`;
  ctx.io.out(`Fit: first cue ${seconds(f.shift_first_ms)}, last cue ${seconds(f.shift_last_ms)}${speed}`);
  ctx.io.out(`${f.matched} of ${f.cues} cues match the reference (median error ${f.median_error_ms} ms).`);
  if (r.status === "dry_run") ctx.io.out(`Would rewrite ${r.subtitle} (the original kept as ${r.backup}).`);
  else ctx.io.out(`Rewrote ${r.subtitle}; the original is ${r.backup}.`);
}

export async function syncCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values, positionals } = parseOrUsage(() =>
    parseArgs({
      args: argv,
      options: {
        ...COMMON_OPTIONS,
        ref: { type: "string" },
        track: { type: "string" },
        "dry-run": { type: "boolean", short: "n" },
      },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (values.help) {
    ctx.io.out(SYNC_HELP);
    return EXIT.OK;
  }
  if (positionals.length < 1 || positionals.length > 2)
    throw usageError("Give a video and, optionally, its subtitle. See `subs sync --help`.");
  if (values.ref !== undefined && values.track !== undefined) throw usageError("Use --ref or --track, not both.");

  const result = await syncSubtitle(
    {
      video: path(positionals[0]!),
      subtitle: positionals[1] === undefined ? undefined : path(positionals[1]),
      ref: values.ref === undefined ? undefined : path(values.ref),
      track: intOpt(values.track, "track", 1),
      dryRun: values["dry-run"] ?? false,
    },
    (m) => ctx.io.err(m),
  );
  if (values.json) printJson(ctx.io, result);
  else report(ctx, result);
  return EXIT.OK;
}
