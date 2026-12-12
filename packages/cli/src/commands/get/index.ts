/** `subs get`: arguments and help; the work is in video.ts (one file) and folder.ts. */

import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import type { Context } from "../../context";
import { EXIT, usageError } from "../../errors";
import { FILTER_HELP, FILTER_OPTIONS, specFrom } from "../../options/filters";
import { OUTPUT_HELP, OUTPUT_OPTIONS, outputFrom } from "../../options/output";
import { COMMON_OPTIONS, intOpt, parseOrUsage } from "../../options/values";
import { getFolder } from "./folder";
import type { GetOptions } from "./shared";
import { getVideo } from "./video";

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
