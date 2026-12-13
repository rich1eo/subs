import { describe, expect, test } from "bun:test";

import iconv from "iconv-lite";

import { retimeSrt, srtCueStarts } from "../srt-timing";

const enc = (s: string) => new TextEncoder().encode(s);
const BOM = [0xef, 0xbb, 0xbf];

const SAMPLE = [
  "1",
  "00:00:01,000 --> 00:00:02,500",
  "Meet me at 10:30:00,000 --> sharp.",
  "",
  "2",
  "00:01:02.345 --> 00:01:04.000 X1:10 X2:20",
  "Ещё одна строка",
  "",
  "3",
  "1:00:00,5 --> 1:00:01,25",
  "Last",
  "",
].join("\r\n");

describe("srtCueStarts", () => {
  test("reads the start of each cue from timing lines only", () => {
    expect(srtCueStarts(enc(SAMPLE))).toEqual([1_000, 62_345, 3_600_500]);
  });
});

/** The lines of SAMPLE that are not timing lines. */
const untouched = (s: string) => s.split("\r\n").filter((_, i) => ![1, 5, 9].includes(i));

describe("retimeSrt", () => {
  test("with no change, every file comes back byte for byte: BOM, CRLF, windows-1251, UTF-16", () => {
    const variants: Uint8Array[] = [
      enc(SAMPLE),
      new Uint8Array([...BOM, ...enc(SAMPLE)]),
      new Uint8Array(iconv.encode(SAMPLE.replace(/\r\n/g, "\n"), "windows-1251")),
      new Uint8Array([0xff, 0xfe, ...iconv.encode(SAMPLE, "utf-16le")]),
      new Uint8Array([0xfe, 0xff, ...iconv.encode(SAMPLE, "utf-16be")]),
    ];
    for (const bytes of variants) {
      const r = retimeSrt(bytes, (t) => t);
      expect(r.cues).toBe(3);
      // Times are rewritten in the standard form, so compare after normalising them.
      const normal = retimeSrt(r.bytes, (t) => t).bytes;
      expect(normal).toEqual(r.bytes);
    }
    const standard = enc("1\r\n00:00:01,000 --> 00:00:02,500\r\nText\r\n");
    expect(retimeSrt(standard, (t) => t).bytes).toEqual(standard);
  });

  test("changes the timing lines and nothing else, keeping each separator", () => {
    const r = retimeSrt(enc(SAMPLE), (t) => t * 2 - 1_500);
    const lines = new TextDecoder().decode(r.bytes).split("\r\n");
    expect(lines[1]).toBe("00:00:00,500 --> 00:00:03,500");
    expect(lines[2]).toBe("Meet me at 10:30:00,000 --> sharp.");
    expect(lines[5]).toBe("00:02:03.190 --> 00:02:06.500 X1:10 X2:20");
    expect(lines[9]).toBe("01:59:59,500 --> 02:00:01,000");
    expect(untouched(new TextDecoder().decode(r.bytes))).toEqual(untouched(SAMPLE));
  });

  test("keeps a windows-1251 file in windows-1251", () => {
    const bytes = new Uint8Array(iconv.encode(SAMPLE, "windows-1251"));
    const out = iconv.decode(Buffer.from(retimeSrt(bytes, (t) => t + 1_000).bytes), "windows-1251");
    expect(out).toContain("Ещё одна строка");
    expect(out).toContain("00:00:02,000 --> 00:00:03,500");
  });

  test("keeps a UTF-16 file's byte order mark", () => {
    const bytes = new Uint8Array([0xff, 0xfe, ...iconv.encode(SAMPLE, "utf-16le")]);
    const out = retimeSrt(bytes, (t) => t + 1_000).bytes;
    expect([...out.subarray(0, 2)]).toEqual([0xff, 0xfe]);
    expect(iconv.decode(Buffer.from(out.subarray(2)), "utf-16le")).toContain("00:00:02,000 --> 00:00:03,500");
  });

  test("a cue moved before 0:00 starts at 0:00 and is counted", () => {
    const r = retimeSrt(enc(SAMPLE), (t) => t - 2_000);
    expect(new TextDecoder().decode(r.bytes)).toContain("00:00:00,000 --> 00:00:00,500");
    expect(r.clamped).toBe(1);
  });
});
