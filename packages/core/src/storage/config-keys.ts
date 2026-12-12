/** The settings `subs config set` accepts, with a parser and a help line for each. */

import { invalidInput } from "../errors";
import { isValidEncoding } from "../media/encoding";
import { SUB_FORMATS } from "../media/naming";
import type { Config } from "./settings";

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
