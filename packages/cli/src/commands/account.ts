/** quota, login and logout. */
import { parseArgs } from "node:util";

import { describeError, SECRET } from "@subs/core";

import type { Context } from "../context";
import { CliError, EXIT } from "../errors";
import { printJson } from "../io";
import { COMMON_OPTIONS, parseOrUsage } from "../options/values";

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

export const LOGIN_HELP = `Usage: subs login

Save your OpenSubtitles API key and (optionally) your account login in the
macOS Keychain. Asks interactively; the password is never echoed.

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
  const apiKey =
    (
      await io.ask(
        `API key${current.apiKey ? " [Enter keeps the saved one]" : ""} (from https://www.opensubtitles.com/consumers): `,
      )
    ).trim() || current.apiKey;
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

  await ctx.secrets.delete(SECRET.session);
  const client = ctx.createClient({ apiKey, username, password });
  if (username && password) {
    const result = await client.login();
    io.out(
      `Logged in as ${username} (${result.level ?? "user"}${result.vip ? ", VIP" : ""}): ${result.allowed_downloads ?? "?"} downloads a day.`,
    );
  } else {
    io.out("Saved the API key. Downloads will be anonymous (about 5 a day).");
  }
  await ctx.secrets.set(SECRET.apiKey, apiKey);
  if (username && password) {
    await ctx.secrets.set(SECRET.username, username);
    await ctx.secrets.set(SECRET.password, password);
  } else {
    await ctx.secrets.delete(SECRET.username);
    await ctx.secrets.delete(SECRET.password);
  }
  io.out(`Saved in ${ctx.secrets.kind === "keychain" ? "the Keychain" : "memory only (SUBS_NO_KEYCHAIN is set)"}.`);
  if (current.sources.apiKey === "env" || current.sources.username === "env") {
    io.err("Note: OPENSUBTITLES_* environment variables are set and take precedence over what was just saved.");
  }
  return EXIT.OK;
}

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
