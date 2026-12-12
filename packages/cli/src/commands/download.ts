import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { extensionForFormat, obtainRequestFor, obtainSubtitle, sanitizeFileName, writeSubtitleFile } from "@subs/core";

import type { Context } from "../context";
import { CliError, EXIT, usageError } from "../errors";
import { printJson } from "../io";
import { OUTPUT_HELP, OUTPUT_OPTIONS, outputFrom } from "../options/output";
import { COMMON_OPTIONS, intOpt, parseOrUsage } from "../options/values";

export const DOWNLOAD_HELP = `Usage: subs download <file_id> [-o <file or folder>] [options]

Download one subtitle by its FILE_ID (from \`subs search\`). Uses one of your
daily downloads unless it was downloaded before.

  -o, --out <path>       File to write, or a folder to write into (default: current folder,
                         named after the subtitle)
  -f, --force            Overwrite an existing file

${OUTPUT_HELP}

      --json             Machine-readable output on stdout
  -h, --help             Show this help`;

export async function downloadCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values, positionals } = parseOrUsage(() =>
    parseArgs({
      args: argv,
      options: {
        ...COMMON_OPTIONS,
        ...OUTPUT_OPTIONS,
        out: { type: "string", short: "o" },
        force: { type: "boolean", short: "f" },
      },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (values.help) {
    ctx.io.out(DOWNLOAD_HELP);
    return EXIT.OK;
  }
  if (positionals.length !== 1) throw usageError("Give exactly one FILE_ID. See `subs download --help`.");
  const fileId = intOpt(positionals[0], "file_id", 1)!;
  const output = outputFrom(values, ctx.config);
  const ext = extensionForFormat(output.format);
  const force = values.force ?? false;

  // An explicit file path can be checked before spending a download.
  const out = values.out ? resolve(values.out.replace(/^~(?=\/)/, process.env.HOME ?? "~")) : null;
  const outIsDir = out !== null && ((await stat(out).catch(() => null))?.isDirectory() ?? values.out!.endsWith("/"));
  if (out && !outIsDir && !force && (await stat(out).catch(() => null))) {
    throw new CliError(`${out} already exists. Use --force to overwrite it.`, EXIT.EXISTS);
  }

  const obtained = await obtainSubtitle(ctx.client, ctx.cache, obtainRequestFor(fileId, output), (m) => ctx.io.err(m));
  const name = sanitizeFileName(obtained.fileName, `subtitle-${fileId}`, ext);
  const target = out && !outIsDir ? out : join(out ?? process.cwd(), name);
  if (!force && (await stat(target).catch(() => null))) {
    throw new CliError(
      `${target} already exists. Use --force to overwrite it (the subtitle is cached, so rerunning costs nothing).`,
      EXIT.EXISTS,
    );
  }
  const processed = await writeSubtitleFile(target, obtained.bytes, { output, force }, (m) => ctx.io.err(m));

  if (values.json) {
    printJson(ctx.io, {
      status: "saved",
      file_id: fileId,
      saved_to: target,
      from_cache: obtained.fromCache,
      encoding: { source: processed.sourceEncoding, output: processed.outputEncoding, lossy: processed.lossy },
      quota: obtained.quota,
    });
  } else {
    ctx.io.out(`Saved ${target}`);
    if (obtained.fromCache) ctx.io.out("From the cache: no download used.");
    else if (obtained.quota?.remaining !== null && obtained.quota?.remaining !== undefined) {
      ctx.io.out(
        `Downloads left: ${obtained.quota.remaining}${obtained.quota.reset_time ? ` (resets in ${obtained.quota.reset_time})` : ""}.`,
      );
    }
  }
  return EXIT.OK;
}
