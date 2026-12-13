/**
 * Reading and rewriting the times of an SRT file without touching anything else in it.
 *
 * Only the timing lines ("00:01:02,345 --> 00:01:04,000") change. The other bytes stay exactly as
 * they were: same encoding, BOM, line endings and text. Timing lines are plain ASCII, so in any
 * ASCII-compatible encoding (UTF-8, windows-1251, ...) they are rewritten byte for byte; UTF-16
 * files are decoded and encoded again with their byte order mark.
 */

import iconv from "iconv-lite";

const TIMING_LINE =
  /^([ \t]*)(\d{1,3}):(\d{2}):(\d{2})([,.])(\d{1,3})([ \t]*-->[ \t]*)(\d{1,3}):(\d{2}):(\d{2})([,.])(\d{1,3})(.*)$/gm;

const toMs = (h: string, m: string, s: string, frac: string) =>
  ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(frac.padEnd(3, "0"));

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

function formatTime(ms: number, separator: string): string {
  const t = Math.max(0, Math.round(ms));
  return `${pad(Math.floor(t / 3_600_000))}:${pad(Math.floor((t % 3_600_000) / 60_000))}:${pad(Math.floor((t % 60_000) / 1000))}${separator}${pad(t % 1000, 3)}`;
}

interface Text {
  text: string;
  encode(text: string): Uint8Array;
}

/** The file as a string in which every byte of a timing line is one character, and the way back. */
function asText(bytes: Uint8Array): Text {
  const bom =
    bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null;
  if (bom) {
    const head = bytes.subarray(0, 2);
    return {
      text: iconv.decode(Buffer.from(bytes.subarray(2)), bom),
      encode: (text) => new Uint8Array(Buffer.concat([head, iconv.encode(text, bom)])),
    };
  }
  // latin1 maps each byte to one character and back, so non-timing bytes round-trip unchanged.
  return {
    text: Buffer.from(bytes).toString("latin1"),
    encode: (text) => new Uint8Array(Buffer.from(text, "latin1")),
  };
}

/** Start times (ms) of the cues in an SRT file, in file order. */
export function srtCueStarts(bytes: Uint8Array): number[] {
  return [...asText(bytes).text.matchAll(TIMING_LINE)].map((m) => toMs(m[2]!, m[3]!, m[4]!, m[6]!));
}

export interface Retimed {
  bytes: Uint8Array;
  cues: number;
  /** Cues that would start before 0:00 and were moved to 0:00. */
  clamped: number;
}

/** Every cue start and end passed through `map` (ms → ms); the rest of the file is kept byte for byte. */
export function retimeSrt(bytes: Uint8Array, map: (ms: number) => number): Retimed {
  const file = asText(bytes);
  let cues = 0;
  let clamped = 0;
  const text = file.text.replace(
    TIMING_LINE,
    (
      _line,
      indent: string,
      h1,
      m1,
      s1,
      sep1: string,
      f1,
      arrow: string,
      h2,
      m2,
      s2,
      sep2: string,
      f2,
      rest: string,
    ) => {
      cues++;
      const start = map(toMs(h1, m1, s1, f1));
      if (start < 0) clamped++;
      return `${indent}${formatTime(start, sep1)}${arrow}${formatTime(map(toMs(h2, m2, s2, f2)), sep2)}${rest}`;
    },
  );
  return { bytes: file.encode(text), cues, clamped };
}
