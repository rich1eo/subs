/** `subs quota`: account level and downloads left today. */

import { parseArgs } from "node:util";

import type { Context } from "../../context";
import { EXIT } from "../../errors";
import { printJson } from "../../io";
import { COMMON_OPTIONS, parseOrUsage } from "../../options/values";

export const QUOTA_HELP = `Usage: subs quota [--json]

Show your OpenSubtitles account level and downloads left today (needs \`subs login\`).`;

export async function quotaCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values } = parseOrUsage(() => parseArgs({ args: argv, options: COMMON_OPTIONS, strict: true }));
  if (values.help) {
    ctx.io.out(QUOTA_HELP);
    return EXIT.OK;
  }
  if (!ctx.client.canLogin) {
    const note =
      "Not logged in: downloads are anonymous (about 5 a day per IP address). Run `subs login` to use your account's allowance.";
    if (values.json) printJson(ctx.io, { logged_in: false, note });
    else ctx.io.out(note);
    return EXIT.OK;
  }
  const info = await ctx.client.userInfo();
  if (values.json) {
    printJson(ctx.io, { logged_in: true, username: ctx.credentials.username, ...info });
  } else {
    ctx.io.out(`${ctx.credentials.username} · ${info.level ?? "user"}${info.vip ? " · VIP" : ""}`);
    ctx.io.out(
      `Downloads today: ${info.downloads_count ?? "?"} of ${info.allowed_downloads ?? "?"} used, ${info.remaining_downloads ?? "?"} left.`,
    );
  }
  return EXIT.OK;
}
