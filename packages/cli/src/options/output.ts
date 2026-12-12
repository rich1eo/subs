/** Output options (--encoding, --fps, ...) → core OutputSettings. Used by get and download. */

import { type Config, isValidEncoding, type OutputSettings, SUB_FORMATS } from "@subs/core";

import { usageError } from "../errors";
import { numOpt } from "./values";

export const OUTPUT_OPTIONS = {
  encoding: { type: "string" },
  "strip-tags": { type: "boolean" },
  "keep-tags": { type: "boolean" },
  format: { type: "string" },
  fps: { type: "string" },
  shift: { type: "string" },
} as const;

export const OUTPUT_HELP = `Output:
      --encoding <enc>   keep (default) | utf8 | utf8-bom | windows-1251 | any iconv encoding
      --strip-tags       Remove <i>, <font>, {\\an8} formatting tags   (--keep-tags overrides config)
      --format <fmt>     Format requested from OpenSubtitles: ${SUB_FORMATS.join(" | ")} (default srt)
      --fps <in:out>     Convert frame rate, e.g. 23.976:25
      --shift <seconds>  Shift all cues, e.g. 1.5 or -2`;

interface OutputValues {
  encoding?: string;
  "strip-tags"?: boolean;
  "keep-tags"?: boolean;
  format?: string;
  fps?: string;
  shift?: string;
}

export function outputFrom(values: OutputValues, config: Config): OutputSettings {
  const encoding = values.encoding ?? config.encoding;
  if (!isValidEncoding(encoding))
    throw usageError(`Unknown encoding "${encoding}". Use keep, utf8, utf8-bom or e.g. windows-1251.`);
  const format = values.format ?? config.format;
  if (!SUB_FORMATS.includes(format)) throw usageError(`--format must be one of: ${SUB_FORMATS.join(", ")}.`);
  const settings: OutputSettings = {
    encoding,
    stripTags: values["keep-tags"] ? false : (values["strip-tags"] ?? config.stripTags),
    format,
  };
  if (values.fps !== undefined) {
    const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(values.fps);
    if (!m) throw usageError("--fps must look like 23.976:25 (subtitle fps : video fps).");
    settings.inFps = Number(m[1]);
    settings.outFps = Number(m[2]);
  }
  const shift = numOpt(values.shift, "shift");
  if (shift !== undefined) {
    if (Math.abs(shift) > 3600) throw usageError("--shift must be within ±3600 seconds.");
    settings.timeshift = shift;
  }
  return settings;
}
