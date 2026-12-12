import { parseArgs } from "node:util";

import { CONFIG_KEYS, type ConfigKey, DEFAULT_CONFIG } from "@subs/core";

import type { Context } from "../context";
import { EXIT, usageError } from "../errors";
import { printJson } from "../io";
import { COMMON_OPTIONS, parseOrUsage } from "../options/values";

const KEY_LINES = Object.entries(CONFIG_KEYS)
  .map(([key, def]) => `  ${key.padEnd(12)} ${def.help}`)
  .join("\n");

export const CONFIG_HELP = `Usage: subs config [set <key> <value> | unset <key>] [--json]

Show or change defaults (saved in ~/.config/subs/config.json).

Keys:
${KEY_LINES}

Examples:
  subs config set languages en,de
  subs config set encoding utf8-bom
  subs config unset encoding`;

export async function configCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values, positionals } = parseOrUsage(() =>
    parseArgs({ args: argv, options: COMMON_OPTIONS, allowPositionals: true, strict: true }),
  );
  if (values.help) {
    ctx.io.out(CONFIG_HELP);
    return EXIT.OK;
  }
  const [action, key, ...rest] = positionals;

  if (action === undefined) {
    const creds = ctx.credentials;
    const credentials = {
      api_key: creds.apiKey ? `set (${creds.sources.apiKey})` : "not set",
      username: creds.username ? `${creds.username} (${creds.sources.username})` : "not set",
      password: creds.password ? `set (${creds.sources.password})` : "not set",
    };
    if (values.json) printJson(ctx.io, { path: ctx.configPath, config: ctx.config, credentials, cache: ctx.cache.dir });
    else {
      ctx.io.out(`Config: ${ctx.configPath}`);
      ctx.io.out(JSON.stringify(ctx.config, null, 2));
      ctx.io.out(
        `API key: ${credentials.api_key} · username: ${credentials.username} · password: ${credentials.password}`,
      );
      ctx.io.out(`Cache: ${ctx.cache.dir}`);
    }
    return EXIT.OK;
  }

  if (action !== "set" && action !== "unset")
    throw usageError(
      `Unknown action "${action}". Use \`subs config set <key> <value>\` or \`subs config unset <key>\`.`,
    );
  if (!key || !(key in CONFIG_KEYS))
    throw usageError(`Unknown key "${key ?? ""}". Keys: ${Object.keys(CONFIG_KEYS).join(", ")}.`);
  const def = CONFIG_KEYS[key as ConfigKey];
  const next = { ...ctx.config };
  if (action === "set") {
    const value = rest.join(" ").trim();
    if (!value) throw usageError(`Give a value: subs config set ${key} <value>`);
    (next as Record<string, unknown>)[def.field] = def.parse(value);
  } else {
    (next as Record<string, unknown>)[def.field] = DEFAULT_CONFIG[def.field];
  }
  await ctx.saveConfig(next);
  if (values.json) printJson(ctx.io, { path: ctx.configPath, config: next });
  else ctx.io.out(`${key} = ${JSON.stringify(next[def.field])}`);
  return EXIT.OK;
}
