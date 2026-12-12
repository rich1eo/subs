import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { describeTarget, searchSubtitles, toView } from "@subs/core";

import type { Context } from "../context";
import { EXIT, usageError } from "../errors";
import { FLAGS_LEGEND, renderTable } from "../format";
import { printJson } from "../io";
import { FILTER_HELP, FILTER_OPTIONS, specFrom } from "../options/filters";
import { COMMON_OPTIONS, intOpt, parseOrUsage } from "../options/values";

export const SEARCH_HELP = `Usage: subs search <video file | title> [options]

Search OpenSubtitles. Searching is free: it uses none of your daily downloads.
Given a video file, it is hashed (exact matches are flagged "hash") and its
name is parsed for title, year, season and episode.

Examples:
  subs search "The Matrix" --year 1999 --lang en
  subs search ~/Movies/Show.S01E02.1080p.WEB.mkv --lang en,de
  subs search "Chicago Fire" -s 14 -e 1 --lang en --json

${FILTER_HELP}

Other:
      --limit <n>        Results to show (default 20)
      --json             Machine-readable output on stdout
  -h, --help             Show this help`;

export async function searchCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values, positionals } = parseOrUsage(() =>
    parseArgs({
      args: argv,
      options: { ...COMMON_OPTIONS, ...FILTER_OPTIONS, limit: { type: "string" } },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (values.help) {
    ctx.io.out(SEARCH_HELP);
    return EXIT.OK;
  }
  const target = positionals.join(" ").trim();
  if (!target && !values.imdb && !values.tmdb)
    throw usageError("Give a video file or a title to search for. See `subs search --help`.");

  const spec = { ...specFrom(values, ctx.config), ...(await fileOrQuery(target)) };
  const outcome = await searchSubtitles(ctx.provider, spec);
  const limit = intOpt(values.limit, "limit", 1, 250) ?? 20;
  const views = outcome.results.slice(0, limit).map(toView);

  if (values.json) {
    printJson(ctx.io, {
      query: outcome.filters,
      guessed: outcome.guessed,
      moviehash: outcome.moviehash,
      resolved_feature: outcome.resolvedFeature,
      total_count: outcome.totalCount,
      returned: views.length,
      results: views,
      notes: outcome.notes,
    });
  } else {
    for (const note of outcome.notes) ctx.io.err(note);
    if (views.length === 0) {
      ctx.io.err("No subtitles found. Try other languages, --fuzzy, or drop --year.");
    } else {
      const first = views[0]!;
      ctx.io.out(
        `${describeTarget(first)} · ${outcome.totalCount.toLocaleString("en-US")} found, showing ${views.length}`,
      );
      ctx.io.out(renderTable(views, ctx.io.columns));
      ctx.io.out(FLAGS_LEGEND);
      ctx.io.out("Download one with: subs get <video> --pick <FILE_ID>   or   subs download <FILE_ID>");
    }
  }
  return views.length > 0 ? EXIT.OK : EXIT.NOT_FOUND;
}

/** A path to an existing file means "search for this video"; anything else is a title. */
async function fileOrQuery(target: string): Promise<{ file?: string; query?: string }> {
  if (!target) return {};
  const path = resolve(target.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
  const info = await stat(path).catch(() => null);
  if (info?.isDirectory())
    throw usageError(`${target} is a folder. Use \`subs get ${target}\` to fetch subtitles for every video in it.`);
  if (info?.isFile()) return { file: path };
  return { query: target };
}
