/** `subs login`: ask for the API key and account, check them, and save them in the Keychain. */

import { parseArgs } from "node:util";

import { SECRET } from "@subs/core";

import type { Context } from "../../context";
import { CliError, EXIT } from "../../errors";
import { COMMON_OPTIONS, parseOrUsage } from "../../options/values";

export const LOGIN_HELP = `Usage: subs login

Save your OpenSubtitles API key and (optionally) your account login in the
macOS Keychain. Asks interactively; the API key and the password are never
echoed, so neither stays on the screen or in the terminal's scrollback.

  API key: create a free one at https://www.opensubtitles.com/consumers
  Account: a free account at https://www.opensubtitles.com gives more downloads
           per day than anonymous use.

Environment variables override what is saved: OPENSUBTITLES_API_KEY,
OPENSUBTITLES_USERNAME, OPENSUBTITLES_PASSWORD.`;

export async function loginCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values } = parseOrUsage(() =>
    parseArgs({ args: argv, options: { help: COMMON_OPTIONS.help }, strict: true }),
  );
  if (values.help) {
    ctx.io.out(LOGIN_HELP);
    return EXIT.OK;
  }
  const { io } = ctx;
  if (!io.interactive) {
    throw new CliError(
      "`subs login` asks for your password, so it needs a terminal. For scripts, set OPENSUBTITLES_API_KEY, OPENSUBTITLES_USERNAME and OPENSUBTITLES_PASSWORD instead.",
      EXIT.USAGE,
    );
  }
  const current = ctx.credentials;
  // The key is a secret too: read it like the password, without echo, and only say that it arrived.
  const typedKey = (
    await io.askHidden(
      `API key${current.apiKey ? " [Enter keeps the saved one]" : ""} (from https://www.opensubtitles.com/consumers; not shown as you paste): `,
    )
  ).trim();
  if (typedKey) io.err(`API key received (${typedKey.length} characters).`);
  const apiKey = typedKey || current.apiKey;
  if (!apiKey) throw new CliError("An API key is required.", EXIT.USAGE);
  const username =
    (
      await io.ask(
        `OpenSubtitles username${current.username ? ` [${current.username}]` : ""} (Enter to skip and stay anonymous): `,
      )
    ).trim() || current.username;
  let password: string | null = null;
  if (username) {
    const keep = current.password && username === current.username ? " [Enter keeps the saved one]" : "";
    password = (await io.askHidden(`Password${keep}: `)) || (keep ? current.password : null);
    if (!password) throw new CliError("A password is required to log in (or leave the username empty).", EXIT.USAGE);
  }

  const client = ctx.createClient({ apiKey, username, password });
  if (username && password) {
    const result = await client.login();
    io.out(
      `Logged in as ${username} (${result.level ?? "user"}${result.vip ? ", VIP" : ""}): ${result.allowed_downloads ?? "?"} downloads a day.`,
    );
  } else {
    io.out("Saved the API key. Downloads will be anonymous (about 5 a day).");
  }
  // Everything in one write, the new session (kept by client.login) included: a complete set is
  // saved even when the old one could not be read.
  const account = username && password;
  await ctx.secrets.update({
    [SECRET.apiKey]: apiKey,
    [SECRET.username]: account ? username : null,
    [SECRET.password]: account ? password : null,
    [SECRET.session]: account ? await ctx.secrets.get(SECRET.session) : null,
  });
  io.out(`Saved in ${ctx.secrets.kind === "keychain" ? "the Keychain" : "memory only (SUBS_NO_KEYCHAIN is set)"}.`);
  if (current.sources.apiKey === "env" || current.sources.username === "env") {
    io.err("Note: OPENSUBTITLES_* environment variables are set and take precedence over what was just saved.");
  }
  return EXIT.OK;
}
