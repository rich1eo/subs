/** `subs get <video>`: find candidates, choose one (prompt, --pick or --yes), save it next to the video. */

import { basename } from "node:path";

import { describeTarget, findCandidates, isCached, pathExists, type ResultView } from "@subs/core";

import type { Context } from "../../context";
import { EXIT, usageError } from "../../errors";
import { FLAGS_LEGEND, renderTable } from "../../format";
import { printJson } from "../../io";
import { describeChoice, type GetOptions, quotaLine, save, targetFor } from "./shared";

export async function getVideo(ctx: Context, video: string, o: GetOptions): Promise<number> {
  const { io } = ctx;
  const { outcome, views } = await findCandidates(ctx.provider, video, o.spec);
  if (!o.json) for (const note of outcome.notes) io.err(note);

  if (views.length === 0) {
    if (o.json) printJson(io, { status: "not_found", video, notes: outcome.notes });
    else io.err(`No subtitles found for ${basename(video)}. Try \`subs search\` with other languages or --fuzzy.`);
    return EXIT.NOT_FOUND;
  }

  let choice: ResultView | null;
  if (o.pick !== undefined) {
    choice = views.find((v) => v.file_id === o.pick) ?? null;
    if (!choice)
      throw usageError(
        `FILE_ID ${o.pick} is not among the results for this video. Use \`subs download ${o.pick} -o <path>\` to fetch it anyway.`,
      );
  } else if (o.yes || o.dryRun) {
    choice = views[0]!;
  } else if (io.interactive && !o.json) {
    io.out(basename(video));
    io.out(`${describeTarget(views[0]!)} · hash ${outcome.moviehash ?? "unavailable"} · ${views.length} candidates`);
    choice = await promptChoice(ctx, views.slice(0, o.limit));
    if (!choice) {
      io.err("Cancelled.");
      return EXIT.OK;
    }
  } else {
    const candidates = views.slice(0, o.limit);
    if (o.json) {
      printJson(io, {
        status: "choice_required",
        video,
        moviehash: outcome.moviehash,
        candidates,
        hint: "Rerun with --pick <file_id> to choose one, or --yes to take the first. --dry-run shows the pick without downloading.",
      });
    } else {
      io.out(renderTable(candidates, io.columns));
      io.out(FLAGS_LEGEND);
      io.err("Not a terminal, so not asking: rerun with --pick <FILE_ID> or --yes.");
    }
    return EXIT.CHOICE_REQUIRED;
  }

  const target = targetFor(video, choice, o);
  if (o.dryRun) {
    const targetExists = await pathExists(target);
    const cached = await isCached(ctx.cache, choice, o.output);
    if (o.json) {
      printJson(io, {
        status: "dry_run",
        video,
        choice,
        would_save_to: target,
        target_exists: targetExists,
        cached,
        candidates: views.slice(0, o.limit),
      });
    } else {
      io.out(`Would save ${describeChoice(choice)}`);
      io.out(`  → ${target}${targetExists ? " (exists; needs --force)" : ""}`);
      io.out(cached ? "  Already downloaded before: no download would be used." : "  Would use 1 download.");
    }
    return EXIT.OK;
  }

  const saved = await save(ctx, choice, target, o);
  if (o.json) {
    printJson(io, { status: "saved", video, subtitle: choice, ...saved });
  } else {
    io.out(`Saved ${basename(saved.saved_to)}  (${describeChoice(choice)})`);
    if (saved.from_cache) io.out("From the cache: no download used.");
    const q = quotaLine(saved.quota);
    if (q) io.out(q);
  }
  return EXIT.OK;
}

async function promptChoice(ctx: Context, views: ResultView[]): Promise<ResultView | null> {
  ctx.io.out(renderTable(views, ctx.io.columns));
  ctx.io.out(FLAGS_LEGEND);
  for (;;) {
    const answer = (await ctx.io.ask(`Pick a subtitle [1-${views.length}, Enter = 1, q = cancel]: `))
      .trim()
      .toLowerCase();
    if (answer === "") return views[0]!;
    if (answer === "q") return null;
    const n = Number(answer);
    if (Number.isInteger(n) && n >= 1 && n <= views.length) return views[n - 1]!;
    ctx.io.err("Enter a number from the list.");
  }
}
