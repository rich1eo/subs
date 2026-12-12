import { stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";

import {
  describeTarget,
  findCandidates,
  flags,
  type FolderItem,
  type FolderPlan,
  isCached,
  type ItemStatus,
  type OutputSettings,
  pathExists,
  planFolder,
  type Quota,
  type ResultView,
  runFolderPlan,
  saveSubtitle,
  type SearchSpec,
  subtitleTargetFor,
} from "@subs/core";

import type { Context } from "../context";
import { EXIT, usageError } from "../errors";
import { FLAGS_LEGEND, renderTable } from "../format";
import {
  COMMON_OPTIONS,
  FILTER_HELP,
  FILTER_OPTIONS,
  intOpt,
  OUTPUT_HELP,
  OUTPUT_OPTIONS,
  outputFrom,
  parseOrUsage,
  printJson,
  specFrom,
} from "./common";

export const GET_HELP = `Usage: subs get <video file | folder> [options]

Find the best subtitle for a video and save it next to it with the same name
("Movie.2024.mkv" → "Movie.2024.srt"), ready for a TV player.

Each new download uses one of your daily OpenSubtitles downloads. Files already
downloaded are kept in a cache and never cost a download again.

With a folder, every video in it without a subtitle gets one (not recursive).

Choosing:
  In a terminal you pick from a list. Elsewhere (scripts, agents) pass:
  -y, --yes              Take the best-ranked subtitle (or, for a folder, confirm the plan)
      --pick <file_id>   Take this subtitle (a FILE_ID from the list or \`subs search\`)
  -n, --dry-run          Show what would be downloaded and where; download nothing

Saving:
  -f, --force            Overwrite an existing subtitle file
      --lang-suffix      Save as Movie.en.srt instead of Movie.srt

${OUTPUT_HELP}

${FILTER_HELP}

Other:
      --limit <n>        Candidates to list (default 10)
      --json             Machine-readable output on stdout; never prompts
  -h, --help             Show this help

Exit codes: 0 ok, 2 usage, 3 nothing found, 4 choice or confirmation needed,
5 download quota used up, 6 API key or login problem, 7 file exists`;

interface GetOptions {
  spec: Omit<SearchSpec, "query" | "file">;
  output: OutputSettings;
  langSuffix: boolean;
  yes: boolean;
  pick?: number;
  dryRun: boolean;
  force: boolean;
  json: boolean;
  limit: number;
}

export async function getCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values, positionals } = parseOrUsage(() =>
    parseArgs({
      args: argv,
      options: {
        ...COMMON_OPTIONS,
        ...FILTER_OPTIONS,
        ...OUTPUT_OPTIONS,
        yes: { type: "boolean", short: "y" },
        pick: { type: "string" },
        "dry-run": { type: "boolean", short: "n" },
        force: { type: "boolean", short: "f" },
        "lang-suffix": { type: "boolean" },
        limit: { type: "string" },
      },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (values.help) {
    ctx.io.out(GET_HELP);
    return EXIT.OK;
  }
  if (positionals.length !== 1) throw usageError("Give exactly one video file or folder. See `subs get --help`.");
  const path = resolve(positionals[0]!.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
  const info = await stat(path).catch(() => null);
  if (!info) throw usageError(`No such file or folder: ${positionals[0]}`);

  const o: GetOptions = {
    spec: specFrom(values, ctx.config),
    output: outputFrom(values, ctx.config),
    langSuffix: values["lang-suffix"] ?? ctx.config.langSuffix,
    yes: values.yes ?? false,
    pick: intOpt(values.pick, "pick", 1),
    dryRun: values["dry-run"] ?? false,
    force: values.force ?? false,
    json: values.json ?? false,
    limit: intOpt(values.limit, "limit", 1, 100) ?? 10,
  };
  if (info.isDirectory()) return getFolder(ctx, path, o);
  if (!info.isFile()) throw usageError(`${positionals[0]} is not a regular file.`);
  return getVideo(ctx, path, o);
}

/* ------------------------------------------------------------ shared steps */

const targetFor = (video: string, choice: ResultView, o: GetOptions) =>
  subtitleTargetFor(video, choice, { langSuffix: o.langSuffix, format: o.output.format });

const save = (ctx: Context, choice: ResultView, target: string, o: GetOptions) =>
  saveSubtitle(ctx, choice.file_id, target, o, (m) => ctx.io.err(m));

function describeChoice(v: ResultView): string {
  const f = flags(v);
  return `${v.language ?? "?"}${f ? ` · ${f}` : ""} · ${v.release ?? v.file_name ?? `file ${v.file_id}`}`;
}

function quotaLine(q: Quota | null): string | null {
  if (!q || q.remaining === null) return null;
  return `Downloads left: ${q.remaining}${q.reset_time ? ` (resets in ${q.reset_time})` : ""}.`;
}

/* ------------------------------------------------------------- one video */

async function getVideo(ctx: Context, video: string, o: GetOptions): Promise<number> {
  const { io } = ctx;
  const { outcome, views } = await findCandidates(ctx.client, video, o.spec);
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

/* ------------------------------------------------------------ a folder */

async function getFolder(ctx: Context, dir: string, o: GetOptions): Promise<number> {
  const { io } = ctx;
  if (o.pick !== undefined) throw usageError("--pick works with a single video, not a folder.");
  const plan = await planFolder(ctx, dir, o);
  const { items, toFetch } = plan;
  if (items.length === 0) {
    if (o.json) printJson(io, { status: "not_found", folder: dir, items: [] });
    else io.err(`No video files in ${dir}.`);
    return EXIT.NOT_FOUND;
  }

  if (o.dryRun || toFetch.length === 0) {
    if (o.json)
      printJson(io, {
        status: o.dryRun ? "dry_run" : "nothing_to_do",
        folder: dir,
        remaining_downloads: plan.remaining,
        items,
      });
    else showPlan(ctx, plan);
    return items.some((i) => i.status === "error") ? EXIT.ERROR : EXIT.OK;
  }

  if (!o.yes) {
    if (io.interactive && !o.json) {
      showPlan(ctx, plan);
      const answer = (await io.ask("Download these subtitles? [y/N] ")).trim().toLowerCase();
      if (answer !== "y" && answer !== "yes") {
        io.err("Cancelled.");
        return EXIT.OK;
      }
    } else {
      if (o.json) {
        printJson(io, {
          status: "confirmation_required",
          folder: dir,
          remaining_downloads: plan.remaining,
          items,
          hint: "Rerun with --yes to download the planned subtitles.",
        });
      } else {
        showPlan(ctx, plan);
        io.err("Not a terminal, so not asking: rerun with --yes to download.");
      }
      return EXIT.CHOICE_REQUIRED;
    }
  }

  const { quota, quotaHit } = await runFolderPlan(ctx, plan, o, {
    onItem: (item) => {
      if (!o.json) io.out(planLine(item));
    },
    log: (m) => io.err(m),
  });

  if (o.json) {
    printJson(io, { status: quotaHit ? "quota_exhausted" : "done", folder: dir, quota, items });
  } else {
    const q = quotaLine(quota);
    if (q) io.out(q);
  }
  if (quotaHit) return EXIT.QUOTA;
  return items.some((i) => i.status === "error") ? EXIT.ERROR : EXIT.OK;
}

function showPlan(ctx: Context, plan: FolderPlan): void {
  const { needed, remaining } = plan;
  for (const item of plan.items) ctx.io.out(planLine(item));
  ctx.io.out(
    `${plan.toFetch.length} to download${needed ? `, using up to ${Math.min(needed, remaining ?? needed)} download(s)` : ""}` +
      (remaining !== null
        ? ` (${remaining} left today)`
        : ctx.client.canLogin
          ? ""
          : " (not logged in: anonymous limit, about 5 a day)"),
  );
}

/** One line per folder item; the Record type makes sure every status has one. */
const PLAN_LINES: Record<ItemStatus, (item: FolderItem, name: string) => string> = {
  planned: (i, name) =>
    `• ${name} → ${basename(i.target!)}  (${describeChoice(i.choice!)}${i.cached ? " · cached" : ""})`,
  saved: (i, name) =>
    `✓ ${name} → ${basename(i.target!)}  (${describeChoice(i.choice!)}${i.saved?.from_cache ? " · cached" : ""})`,
  skipped: (i, name) => `– ${name}: skipped, ${i.reason}`,
  not_found: (_, name) => `✗ ${name}: no subtitles found`,
  deferred: (i, name) => `… ${name}: later, ${i.reason}`,
  quota_exhausted: (i, name) => `✗ ${name}: ${i.error}`,
  error: (i, name) => `! ${name}: ${i.error}`,
};

function planLine(item: FolderItem): string {
  return PLAN_LINES[item.status](item, basename(item.video));
}
