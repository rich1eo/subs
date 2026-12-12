import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { sanitizeFileName, subtitlePathFor } from "../naming";

/** A path in the test folder, with this platform's separators (subtitlePathFor returns native paths). */
const tv = (name: string) => join("/tv", name);

describe("naming", () => {
  test("the subtitle sits next to the video with the same name", () => {
    expect(subtitlePathFor(tv("Show.S01E02.1080p.mkv"))).toBe(tv("Show.S01E02.1080p.srt"));
    expect(subtitlePathFor(tv("Movie (2024).mp4"), { language: "pt-BR" })).toBe(tv("Movie (2024).pt-BR.srt"));
    expect(subtitlePathFor(tv("Movie.mkv"), { format: "webvtt" })).toBe(tv("Movie.vtt"));
  });

  test("untrusted names are made safe", () => {
    expect(sanitizeFileName("../../etc/passwd", "fallback", "srt")).toBe("passwd.srt");
    expect(sanitizeFileName("...", "fallback", "srt")).toBe("fallback.srt");
    expect(sanitizeFileName("Movie.eng.SRT", "f", "srt")).toBe("Movie.eng.SRT");
    expect(sanitizeFileName("a\u0000b:c", "f", "srt")).toBe("abc.srt");
  });
});
