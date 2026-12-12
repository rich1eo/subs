/** User settings in ~/.config/subs/config.json (secrets live in the Keychain, never here). */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { invalidInput } from "../errors";
import { isValidEncoding } from "../media/encoding";
import { SUB_FORMATS } from "../media/naming";

export interface Config {
  /** Subtitle languages, most preferred first (API codes such as en, de, pt-BR). */
  languages: string[];
  /** "keep" writes bytes as downloaded; otherwise utf8, utf8-bom or an iconv encoding. */
  encoding: string;
  stripTags: boolean;
  /** Name files "Movie.en.srt" instead of "Movie.srt". */
  langSuffix: boolean;
  includeAi: boolean;
  /** Format requested from the API (srt, webvtt, ...). */
  format: string;
}

export const DEFAULT_CONFIG: Config = {
  languages: [],
  encoding: "keep",
  stripTags: false,
  langSuffix: false,
  includeAi: false,
  format: "srt",
};

type Env = Record<string, string | undefined>;

export function configDir(env: Env = process.env): string {
  return env.SUBS_CONFIG_DIR || join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "subs");
}

export function cacheDir(env: Env = process.env): string {
  return env.SUBS_CACHE_DIR || join(env.XDG_CACHE_HOME || join(homedir(), ".cache"), "subs");
}

export function parseLanguageList(value: string): string[] {
  const langs = value
    .split(/[,\s]+/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const l of langs) {
    if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,4})?$/.test(l))
      throw invalidInput(`"${l}" is not a language code (examples: en, de, pt-BR, zh-CN).`);
  }
  return langs;
}

function parseBool(value: string): boolean {
  if (/^(true|yes|on|1)$/i.test(value)) return true;
  if (/^(false|no|off|0)$/i.test(value)) return false;
  throw invalidInput(`"${value}" is not true or false.`);
}

/** Keys accepted by `subs config set`, with their parsers. */
export const CONFIG_KEYS = {
  languages: {
    field: "languages",
    parse: parseLanguageList,
    help: "comma-separated language codes, most preferred first",
  },
  encoding: {
    field: "encoding",
    parse: (v: string) => {
      if (!isValidEncoding(v))
        throw invalidInput(`Unknown encoding "${v}". Use keep, utf8, utf8-bom or e.g. windows-1251.`);
      return v;
    },
    help: "keep | utf8 | utf8-bom | windows-1251 | ...",
  },
  "strip-tags": { field: "stripTags", parse: parseBool, help: "remove <i>, <font>, {\\an8} tags (true/false)" },
  "lang-suffix": {
    field: "langSuffix",
    parse: parseBool,
    help: "save as Movie.en.srt instead of Movie.srt (true/false)",
  },
  "include-ai": {
    field: "includeAi",
    parse: parseBool,
    help: "include AI-translated subtitles in results (true/false)",
  },
  format: {
    field: "format",
    parse: (v: string) => {
      if (!SUB_FORMATS.includes(v)) throw invalidInput(`Unknown format "${v}". Use one of: ${SUB_FORMATS.join(", ")}.`);
      return v;
    },
    help: SUB_FORMATS.join(" | "),
  },
} as const satisfies Record<string, { field: keyof Config; parse: (v: string) => unknown; help: string }>;

export type ConfigKey = keyof typeof CONFIG_KEYS;

export async function loadConfig(path: string): Promise<Config> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_CONFIG };
    throw err;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw invalidInput(
      `${path} is not a valid settings file (expected a JSON object). Fix it or delete it to start over.`,
    );
  }
  const raw = parsed as Record<string, unknown>;
  const c = { ...DEFAULT_CONFIG };
  if (Array.isArray(raw.languages)) c.languages = raw.languages.filter((l): l is string => typeof l === "string");
  if (typeof raw.encoding === "string" && isValidEncoding(raw.encoding)) c.encoding = raw.encoding;
  if (typeof raw.stripTags === "boolean") c.stripTags = raw.stripTags;
  if (typeof raw.langSuffix === "boolean") c.langSuffix = raw.langSuffix;
  if (typeof raw.includeAi === "boolean") c.includeAi = raw.includeAi;
  if (typeof raw.format === "string" && SUB_FORMATS.includes(raw.format)) c.format = raw.format;
  return c;
}

export async function saveConfig(path: string, config: Config): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  await rename(tmp, path);
}
