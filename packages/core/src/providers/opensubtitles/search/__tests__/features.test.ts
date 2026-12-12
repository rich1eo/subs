import { describe, expect, test } from "bun:test";

import { pickExactFeature } from "../features";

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

describe("title resolution", () => {
  test("pickExactFeature prefers exact title and year", () => {
    const features = [f(1, "The Matrix Revisited", 2001), f(2, "The Matrix", 1999, 500), f(3, "The Matrix", 2027, 1)];
    expect(pickExactFeature(features, "The Matrix", 1999)?.feature_id).toBe(2);
    expect(pickExactFeature(features, "the matrix")?.feature_id).toBe(2);
    expect(pickExactFeature(features, "The Matrix", 1990)).toBeNull();
  });
});
