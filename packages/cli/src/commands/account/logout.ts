/** `subs logout`: end the session and forget the saved login (and, with --all, the API key). */

import { parseArgs } from "node:util";

import { describeError, SECRET } from "@subs/core";

import type { Context } from "../../context";
import { EXIT } from "../../errors";
import { COMMON_OPTIONS, parseOrUsage } from "../../options/values";

export const LOGOUT_HELP = `Usage: subs logout [--all]

End the OpenSubtitles session and forget the saved username and password.
  --all    Also forget the saved API key`;

export async function logoutCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values } = parseOrUsage(() =>
    parseArgs({ args: argv, options: { help: COMMON_OPTIONS.help, all: { type: "boolean" } }, strict: true }),
  );
  if (values.help) {
    ctx.io.out(LOGOUT_HELP);
    return EXIT.OK;
  }
  await ctx.client
    .logout()
    .catch((err) =>
      ctx.io.err(`Could not end the session at OpenSubtitles (${describeError(err)}); forgetting it anyway.`),
    );
  await ctx.secrets.delete(SECRET.session);
  await ctx.secrets.delete(SECRET.username);
  await ctx.secrets.delete(SECRET.password);
  if (values.all) await ctx.secrets.delete(SECRET.apiKey);
  ctx.io.out(
    values.all
      ? "Logged out and forgot the API key."
      : "Logged out. The API key is still saved (use --all to forget it too).",
  );
  return EXIT.OK;
}
