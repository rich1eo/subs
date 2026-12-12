/** User settings in ~/.config/subs/config.json (secrets live in the Keychain, never here). */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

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
