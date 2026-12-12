import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import iconv from "iconv-lite";

import { parseSubtitle } from "../src/api/types";
import { guessFilename, looksLikeReleaseName } from "../src/guess";
import { existingSubtitles, findVideos, sanitizeFileName, subtitlePathFor } from "../src/paths";
import { pickExactFeature, rank, releaseSimilarity } from "../src/rank";
import { decodeSubtitle, processSubtitle, stripTags } from "../src/subtitle-file";
import { SRT, subRecord, tempDir } from "./helpers";

const sub = (o: Parameters<typeof subRecord>[0]) => parseSubtitle(subRecord(o))!;

const f = (id: number, title: string, year: number, count = 0) => ({
  feature_id: id,
  type: "movie" as const,
  title,
  original_title: null,
  year,
  imdb_id: null,
  tmdb_id: null,
  subtitles_count: count,
});

describe("ranking", () => {
  test("an exact file (hash) match beats everything", () => {
    const ranked = rank(
      [
        sub({ id: "a", fileId: 1, release: "Show.S01E02.1080p.WEB.h264-GRP", downloads: 100000 }),
        sub({ id: "b", fileId: 2, release: "something else", hashMatch: true, downloads: 1 }),
      ],
      { release: "Show.S01E02.1080p.WEB.h264-GRP" },
    );
    expect(ranked.map((r) => r.subtitle.id)).toEqual(["b", "a"]);
  });

  test("closer release names and preferred languages rank higher; multi-CD sets sink", () => {
    const ranked = rank(
      [
        sub({ id: "cd", fileId: 1, release: "Show.S01E02.1080p.WEB.h264-GRP", files: 2 }),
        sub({ id: "far", fileId: 3, release: "Show.S01E02.720p.HDTV.x264-OTHER" }),
        sub({ id: "close", fileId: 4, release: "Show.S01E02.1080p.WEB.h264-GRP" }),
      ],
      { release: "Show.S01E02.1080p.WEB.h264-GRP", releaseGroup: "GRP" },
    );
    expect(ranked.map((r) => r.subtitle.id)).toEqual(["close", "far", "cd"]);
    expect(releaseSimilarity("a.b.c", "a.b.c")).toBe(1);
  });

  test("pickExactFeature prefers exact title and year", () => {
    const features = [f(1, "The Matrix Revisited", 2001), f(2, "The Matrix", 1999, 500), f(3, "The Matrix", 2027, 1)];
    expect(pickExactFeature(features, "The Matrix", 1999)?.feature_id).toBe(2);
    expect(pickExactFeature(features, "the matrix")?.feature_id).toBe(2);
    expect(pickExactFeature(features, "The Matrix", 1990)).toBeNull();
  });
});

describe("filename parsing", () => {
  test("reads title, season, episode and release group", () => {
    const g = guessFilename("/videos/Chicago.Fire.S14E01.1080p.WEB.h264-ETHEL.mkv");
    expect(g).toMatchObject({ title: "Chicago Fire", season: 14, episode: 1, type: "episode", release_group: "ETHEL" });
    expect(g.release_name).toBe("Chicago.Fire.S14E01.1080p.WEB.h264-ETHEL");
    expect(guessFilename("The.Matrix.1999.1080p.BluRay.x264-GRP.mkv")).toMatchObject({
      title: "The Matrix",
      year: 1999,
      type: "movie",
    });
  });

  test("tells release names from titles", () => {
    expect(looksLikeReleaseName("Show.S01E02.720p")).toBe(true);
    expect(looksLikeReleaseName("the office s01e02")).toBe(true);
    expect(looksLikeReleaseName("The Matrix")).toBe(false);
  });
});

describe("subtitle files", () => {
  const bytes = new TextEncoder().encode(SRT);

  test("by default the bytes are left exactly as downloaded", () => {
    const p = processSubtitle(bytes, { encoding: "keep", stripTags: false });
    expect(p.bytes).toBe(bytes);
    expect(p.changed).toBe(false);
  });

  test("strips formatting tags", () => {
    expect(stripTags('<i>Hello</i> <font color="#fff">x</font> {\\an8}top')).toBe("Hello x top");
  });

  test("writes UTF-8 with a BOM", () => {
    const p = processSubtitle(bytes, { encoding: "utf8-bom", stripTags: false });
    expect([...p.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(p.bytes.subarray(3))).toBe(SRT);
  });

  test("converts to and from a legacy code page", () => {
    const p = processSubtitle(bytes, { encoding: "windows-1251", stripTags: true });
    expect(p.lossy).toBe(false);
    expect(iconv.decode(Buffer.from(p.bytes), "windows-1251")).toBe(stripTags(SRT));
    const back = decodeSubtitle(p.bytes);
    expect(back.text).toBe(stripTags(SRT));
    expect(back.encoding).toBe("windows-1251");
  });

  test("flags characters the target encoding can't hold", () => {
    expect(processSubtitle(bytes, { encoding: "windows-1252", stripTags: false }).lossy).toBe(true);
  });
});

describe("paths", () => {
  test("the subtitle sits next to the video with the same name", () => {
    expect(subtitlePathFor("/tv/Show.S01E02.1080p.mkv")).toBe("/tv/Show.S01E02.1080p.srt");
    expect(subtitlePathFor("/tv/Movie (2024).mp4", { language: "pt-BR" })).toBe("/tv/Movie (2024).pt-BR.srt");
    expect(subtitlePathFor("/tv/Movie.mkv", { format: "webvtt" })).toBe("/tv/Movie.vtt");
  });

  test("untrusted names are made safe", () => {
    expect(sanitizeFileName("../../etc/passwd", "fallback", "srt")).toBe("passwd.srt");
    expect(sanitizeFileName("...", "fallback", "srt")).toBe("fallback.srt");
    expect(sanitizeFileName("Movie.eng.SRT", "f", "srt")).toBe("Movie.eng.SRT");
    expect(sanitizeFileName("a\u0000b:c", "f", "srt")).toBe("abc.srt");
  });

  test("finds videos and the subtitles already next to them", async () => {
    const dir = await tempDir();
    for (const name of ["b.S01E10.mkv", "b.S01E2.mkv", "._b.S01E2.mkv", "notes.txt", "b.S01E2.en.srt"])
      await writeFile(join(dir, name), "x");
    await mkdir(join(dir, "sub.mkv"));
    expect(await findVideos(dir)).toEqual([join(dir, "b.S01E2.mkv"), join(dir, "b.S01E10.mkv")]);
    expect(await existingSubtitles(join(dir, "b.S01E2.mkv"))).toEqual([join(dir, "b.S01E2.en.srt")]);
    expect(await existingSubtitles(join(dir, "b.S01E10.mkv"))).toEqual([]);
  });
});
