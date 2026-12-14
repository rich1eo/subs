#!/usr/bin/env bun
/** subs: search and download subtitles from OpenSubtitles.com, ready for a TV player. */

import { ApiError, describeError, SubsError, VERSION } from "@subs/core";

import { loginCommand } from "./commands/account/login";
import { logoutCommand } from "./commands/account/logout";
import { quotaCommand } from "./commands/account/quota";
import { configCommand } from "./commands/config";
import { downloadCommand } from "./commands/download";
import { getCommand } from "./commands/get";
import { searchCommand } from "./commands/search";
import { skillCommand } from "./commands/skill";
import { syncCommand } from "./commands/sync";
import { type Context, type ContextOverrides, createContext } from "./context";
import { EXIT, exitCodeFor } from "./errors";
import { processIo } from "./io";

type Command = (ctx: Context, argv: string[]) => Promise<number>;

export const COMMANDS: Record<string, Command> = {
  search: searchCommand,
  get: getCommand,
  sync: syncCommand,
  download: downloadCommand,
  quota: quotaCommand,
  login: loginCommand,
  logout: logoutCommand,
  config: configCommand,
  skill: skillCommand,
};

/**
 * True unless this run needs no API key or account: help, fixing timing, the agent skill and
 * changing settings leave the secret store closed, so macOS doesn't ask for Keychain access.
 */
function needsCredentials(name: string, argv: string[]): boolean {
  if (argv.includes("-h") || argv.includes("--help")) return false;
  if (name === "sync" || name === "skill") return false;
  if (name === "config") return argv.find((a) => !a.startsWith("-")) === undefined; // show lists where they come from
  return true;
}

/** Commands with a --force flag, which the "file exists" error can point to. */
const FORCE_COMMANDS = new Set(["get", "download"]);

export const HELP = `subs ${VERSION}: subtitles from OpenSubtitles.com, ready for your TV

Usage: subs <command> [options]

Commands:
  get <video|folder>   Find the best subtitle and save it next to the video (Movie.mkv → Movie.srt)
  sync <video> [srt]   Fix a subtitle that runs early, late or drifts (lined up with the video's own)
  search <video|title> List matching subtitles (free: uses no downloads)
  download <file_id>   Download one subtitle by FILE_ID
  quota                Downloads left today
  login | logout       Save or forget your API key and account (macOS Keychain)
  config               Show or change defaults (languages, encoding, ...)
  skill                Teach AI agents (Claude Code, Codex, ...) to use subs

Run \`subs <command> --help\` for details and \`subs --version\` for the version.
Add --json for machine-readable output.

First time:
  1. Create a free API key at https://www.opensubtitles.com/consumers
  2. subs login
  3. subs config set languages en
  4. subs get ~/Movies/Some.Movie.2024.1080p.mkv`;

export async function main(argv: string[], overrides: ContextOverrides = {}): Promise<number> {
  const io = overrides.io ?? processIo();
  const [name, ...rest] = argv;
  if (!name || name === "help" || name === "-h" || name === "--help") {
    io.out(HELP);
    return name ? EXIT.OK : EXIT.USAGE;
  }
  if (name === "--version" || name === "-v" || name === "version") {
    io.out(VERSION);
    return EXIT.OK;
  }
  const command = COMMANDS[name];
  if (!command) {
    io.err(`Unknown command "${name}". Run \`subs --help\`.`);
    return EXIT.USAGE;
  }
  const json = rest.includes("--json");
  try {
    const ctx = await createContext({ ...overrides, io, loadCredentials: needsCredentials(name, rest) });
    return await command(ctx, rest);
  } catch (err) {
    const code = exitCodeFor(err);
    // Core errors don't know the CLI's flags; add the one that fixes this error.
    const hint =
      err instanceof SubsError && err.kind === "exists" && FORCE_COMMANDS.has(name)
        ? " Use --force to overwrite it."
        : "";
    const message = describeError(err) + hint;
    if (json) {
      io.out(
        JSON.stringify(
          {
            status: "error",
            error: {
              message,
              exit_code: code,
              ...(err instanceof ApiError ? { http_status: err.status, reset_time: err.resetTime } : {}),
            },
          },
          null,
          2,
        ),
      );
    } else {
      io.err(`subs: ${message}`);
    }
    return code;
  }
}

if (import.meta.main) {
  process.exitCode = await main(Bun.argv.slice(2));
}
