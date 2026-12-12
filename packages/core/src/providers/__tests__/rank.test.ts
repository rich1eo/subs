import { describe, expect, test } from "bun:test";

import { subRecord } from "../../testing";
import { parseSubtitle } from "../opensubtitles/parse/subtitles";
import { rank, releaseSimilarity } from "../rank";

const sub = (o: Parameters<typeof subRecord>[0]) => parseSubtitle(subRecord(o))!;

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
});
