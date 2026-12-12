import { describe, expect, test } from "bun:test";

import { subRecord } from "../../../testing";
import { pickExactFeature, rank, releaseSimilarity } from "../rank";
import { parseSubtitle } from "../types";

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
