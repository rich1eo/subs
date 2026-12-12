import { describe, expect, test } from "bun:test";

import { guessFilename, looksLikeReleaseName } from "../guess";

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
